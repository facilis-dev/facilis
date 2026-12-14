import { z } from "@facilis.dev/core/zod";
import { eq } from "@facilis.dev/db/pg-core";
import { defineAuthorizedHandler, fail } from "@facilis.dev/core";
import {
  beginTotpChallenge,
  createSession,
  hasConfirmedTotp,
  normalizeEmail,
  totpLoginGate,
  users,
  verifyPassword,
} from "@facilis.dev/auth";
import { setSessionCookie, setTotpChallengeCookie } from "@facilis.dev/nitro/session";
import config from "~/facilis.config";

// A valid PBKDF2 hash of a throwaway password (600k iterations, D-148). The route verifies it
// when the account does not exist or has no password, so the PBKDF2 cost — and therefore the
// response time — is the same whether the email exists or not.
const DUMMY_PASSWORD_HASH =
  "pbkdf2-sha256$600000$RmFjaWxpc0R1bW15U2FsdA==$R2c7KfLrtYyb8TrjXFu297bFQ85/YdT+ZBqc1GLuiEc=";

export default defineAuthorizedHandler(
  {
    permission: [],
    // Canonical form before the lookup: one account per email, regardless of case (D-150).
    body: z.object({ email: z.email().transform(normalizeEmail), password: z.string().min(1) }),
    dbTables: ["users", "sessions", "auth_totp_credentials", "auth_totp_challenges"],
    dbColumns: [
      "users.email",
      "users.isService",
      "sessions.userId",
      "auth_totp_credentials.userId",
      "auth_totp_credentials.confirmedAt",
      "auth_totp_challenges.userId",
    ],
    // Brute force is throttled per client before the PBKDF2 comparison (SEC-04, D-152).
    rateLimit: { maxRequests: 10, windowMs: 60_000 },
    description: "Log in and start a session.",
  },
  async (event, { body, db, log, sudo }) => {
    // The lookup runs before a session exists, and the tightened users policy requires an
    // identity: an anonymous ctx.db read returns zero rows. The audited system elevation is the
    // one documented path for a pre-identity read
    // (D-20261212-authentication-reads-are-a-definer-surface).
    const user = await sudo(
      {
        actor: "system:auth",
        operation: "auth:login:lookup",
        reason: "The password login resolves the account by email before a session exists.",
        tables: ["users"],
      },
      async (elevatedDb) => {
        const [row] = await elevatedDb
          .select({
            id: users.id,
            passwordHash: users.passwordHash,
            isService: users.isService,
            emailVerifiedAt: users.emailVerifiedAt,
          })
          .from(users)
          .where(eq(users.email, body.email))
          .limit(1);
        return row;
      },
    );

    // Same response AND the same PBKDF2 cost for an unknown email, an account without a
    // password (SSO) and a service account: no enumeration by body or by timing (SEC-11).
    const passwordHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    if (user === undefined || user.passwordHash === null || user.isService) {
      await verifyPassword(passwordHash, body.password);
      log.audit({ operation: "auth:login", outcome: "failed", errorCode: "unauthorized" });
      return fail("unauthorized");
    }
    if (!(await verifyPassword(passwordHash, body.password))) {
      log.audit({ operation: "auth:login", outcome: "failed", errorCode: "unauthorized" });
      return fail("unauthorized");
    }

    // D-156: a password account must prove mailbox ownership before a session starts. Checked
    // only after the password succeeded, so the response is not an existence oracle.
    if (config.auth.verification.enabled && user.emailVerifiedAt === null) {
      log.audit({ operation: "auth:login", outcome: "failed", errorCode: "email_unverified" });
      return fail("email_unverified");
    }

    // TOTP second factor (D-20261211): a confirmed credential, or the "required" policy,
    // turns this password login into a challenge step. The feature is off in this template's
    // config by default, so the gate answers "session" and the flow is exactly as before.
    const totp = config.auth.totp;
    const gate = totpLoginGate(totp, await hasConfirmedTotp(db, user.id));
    if (gate.action === "enrollment_required") {
      log.audit({
        operation: "auth:login",
        outcome: "failed",
        errorCode: "totp_enrollment_required",
      });
      return new Response(JSON.stringify({ code: "totp_enrollment_required" }), {
        status: 403,
        headers: { "content-type": "application/json; charset=utf-8" },
      });
    }
    if (gate.action === "challenge") {
      const challengeId = await beginTotpChallenge({ config: totp, db, system: sudo }, user.id);
      setTotpChallengeCookie(event, challengeId);
      // The password factor succeeded; the login stays unfinished until the code verifies.
      log.audit({
        operation: "auth:login",
        outcome: "succeeded",
        details: { method: "password", step: "totp_required" },
      });
      return { mfa: "totp" };
    }

    // Starting the session is a write, and the request is still anonymous: the sessions policy
    // inherits the parent users row, so it needs the same identity the lookup used.
    const session = await sudo(
      {
        actor: "system:auth",
        operation: "auth:login:session",
        reason: "The password factor succeeded before a session exists.",
        tables: ["users", "sessions"],
      },
      (elevatedDb) => createSession(elevatedDb, user.id, { ttlMs: config.auth.sessionDurationMs }),
    );
    // h3's setCookie under the hood: it stages the cookie on the event's response headers,
    // the only surface that survives this response path (D-038).
    setSessionCookie(event, session.id, { ttlMs: config.auth.sessionDurationMs });
    // Audit the successful password sign-in by method only: never the email or password.
    log.audit({ operation: "auth:login", outcome: "succeeded", details: { method: "password" } });

    return { userId: user.id };
  },
);
