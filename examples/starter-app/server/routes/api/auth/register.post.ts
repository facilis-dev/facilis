import { z } from "@facilis.dev/core/zod";
import { eq } from "@facilis.dev/db/pg-core";
import { defineAuthorizedHandler } from "@facilis.dev/core";
import {
  hashPassword,
  normalizeEmail,
  registerInitialAdmin,
  userRoles,
  users,
} from "@facilis.dev/auth";
import config from "~/facilis.config";

const registerRequestSchema = z.object({
  // Canonical form before any lookup or insert: the unique lower(email) index and the stored
  // value then agree, so a case variant can never create a second account (D-150).
  email: z.email().transform(normalizeEmail),
  password: z.string().min(8),
  // The operator's one-time bootstrap secret (SPEC §8.4.3, D-150). An email registration is
  // never promoted to admin without it, so knowing FACILIS_INITIAL_ADMIN is not enough.
  bootstrapToken: z.string().min(1).max(512).optional(),
});

interface Registration {
  readonly kind: "created" | "duplicate";
  readonly userId: string;
  /** Set only for `created`: the bootstrap promotion happened. */
  readonly promoted?: boolean;
}

/**
 * Registration is public and does not start a session. The response is deliberately generic
 * (SEC-04): success and "already registered" return the same body and status instead of an
 * enumerable 409, and the server audit records the real outcome.
 */
export default defineAuthorizedHandler(
  {
    permission: [],
    body: registerRequestSchema,
    dbTables: ["users", "user_roles"],
    dbColumns: ["users.email", "users.tenantId", "user_roles.role"],
    // Registration writes an account: throttled per client so the public surface cannot be used
    // to mass-create accounts (SEC-04, D-152).
    rateLimit: { maxRequests: 5, windowMs: 60_000 },
    description: "Register a user with the default role.",
  },
  async (_event, { body, sudo, log, runtime }) => {
    // Hashing is CPU work and runs for every attempt (duplicate or not), so the response time
    // does not reveal whether the email is already registered.
    const passwordHash = await hashPassword(body.password);

    // The caller is anonymous (registration runs before a session exists): the auth tables belong
    // to the framework, so the writes run as the audited `system:auth` actor instead of widening
    // the route's permissions (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role).
    const registration = await sudo(
      {
        actor: "system:auth",
        operation: "user:register",
        reason: "Registration creates the user and default role before a session exists.",
        tables: ["users", "user_roles"],
      },
      async (elevatedDb): Promise<Registration | null> => {
        // The duplicate check runs inside the same elevation: the tightened users policy makes
        // the anonymous read return zero rows
        // (D-20261212-authentication-reads-are-a-definer-surface).
        const [existing] = await elevatedDb
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, body.email))
          .limit(1);
        if (existing !== undefined) return { kind: "duplicate", userId: existing.id };

        const [user] = await elevatedDb
          .insert(users)
          // The tenant comes from the deployment scope (FACILIS_TENANT_ID / DEFAULT_TENANT_ID),
          // set as app.tenant_id by defineAuthorizedHandler; the column default reads it (D-040).
          .values({ email: body.email, passwordHash })
          .returning({ id: users.id });
        if (user === undefined) return null;

        await elevatedDb
          .insert(userRoles)
          .values({ userId: user.id, role: config.auth.defaultRole })
          .onConflictDoNothing();

        // The promotion needs the operator's bootstrap token, not the email alone (D-150).
        const promoted = await registerInitialAdmin(
          elevatedDb,
          user.id,
          body.bootstrapToken,
          runtime,
        );
        return { kind: "created", userId: user.id, promoted };
      },
    );

    if (registration === null) {
      log.audit({ operation: "auth:register", outcome: "failed", errorCode: "internal_error" });
      return { accepted: true };
    }

    if (registration.kind === "duplicate") {
      log.audit({ operation: "auth:register", outcome: "failed", errorCode: "conflict" });
      return { accepted: true };
    }

    // The initial-admin promotion is recorded as the resulting role, never the email or token.
    log.audit({
      operation: "auth:register",
      outcome: "succeeded",
      details: { role: registration.promoted === true ? "admin" : config.auth.defaultRole },
    });

    return { accepted: true };
  },
);
