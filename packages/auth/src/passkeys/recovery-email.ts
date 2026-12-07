import { and, eq, isNull, sql } from "drizzle-orm";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";

import { randomToken, sha256Hex } from "../crypto.ts";
import { normalizeEmail } from "../email.ts";
import { users } from "../tables.ts";
import { loadPasskeyDescriptors } from "./credentials.ts";
import {
  PASSKEY_EMAIL_RECOVERY_TABLES,
  PASSKEY_RECOVERY_EMAIL_TTL_MS,
  passkeyNow,
  runPasskeySystem,
  type PasskeyDeps,
} from "./deps.ts";
import { PasskeyError } from "./errors.ts";
import { createRegistrationOptions, type PasskeyOptionsResult } from "./options.ts";
import { authPasskeyRecoveryTokens } from "./tables.ts";

/**
 * Emailed recovery links (D-20261207-passkey-enforcement-and-email-recovery).
 *
 * The alternative to the ten break-glass codes: the user asks for a link, the deployment mails
 * `<public origin>/recover/email?token=...`, and the link lets that mailbox owner register a new
 * passkey. The token is single use and short-lived, stored only as `sha256(token)`, and it is
 * burned as soon as the registration options are issued, exactly like a recovery code. Mailbox
 * control therefore becomes an account-recovery factor; that trade-off is why the channel is
 * opt-in, and production deployments must configure the email webhook (D-156).
 */

export interface IssuedRecoveryEmail {
  readonly userId: string;
  readonly email: string;
  /** Plaintext token: goes into the emailed link and is never stored or logged. */
  readonly token: string;
  readonly expiresAt: Date;
}

/**
 * Issues a token for an existing interactive account. `null` means "no such account": the
 * caller answers the same generic response either way, so the endpoint is not a user probe.
 */
export function issueRecoveryEmailToken(
  deps: PasskeyDeps,
  email: string,
): Promise<IssuedRecoveryEmail | null> {
  return runPasskeySystem(
    deps,
    "auth:passkey:recover:email:issue",
    PASSKEY_EMAIL_RECOVERY_TABLES,
    async (db) => {
      const rows = await db
        .select({ id: users.id, email: users.email, isService: users.isService })
        .from(users)
        .where(sql`lower(${users.email}) = ${normalizeEmail(email)}`)
        .limit(1);
      const user = rows[0];
      // A service account never signs in interactively, so it can never be recovered this way.
      if (user === undefined || user.isService === true) return null;

      const now = passkeyNow(deps);
      // Rotate: a new link retires every earlier one (used, expired or still valid), so a mailbox
      // archive cannot keep a previously mailed link alive and the table cannot grow per request.
      await db
        .delete(authPasskeyRecoveryTokens)
        .where(eq(authPasskeyRecoveryTokens.userId, user.id));

      const token = randomToken(32);
      const expiresAt = new Date(now.getTime() + PASSKEY_RECOVERY_EMAIL_TTL_MS);
      await db.insert(authPasskeyRecoveryTokens).values({
        id: await sha256Hex(token),
        userId: user.id,
        createdAt: now,
        expiresAt,
      });
      return { userId: user.id, email: user.email, token, expiresAt };
    },
  );
}

/**
 * Validates and burns one recovery link, then issues REGISTRATION options for its account. A
 * missing, used or expired token is the same `passkey_recovery_invalid`: the token value itself
 * never tells a caller which case it hit.
 */
export function startEmailPasskeyRecovery(
  deps: PasskeyDeps,
  token: string,
): Promise<PasskeyOptionsResult<PublicKeyCredentialCreationOptionsJSON>> {
  return runPasskeySystem(
    deps,
    "auth:passkey:recover:email:options",
    PASSKEY_EMAIL_RECOVERY_TABLES,
    async (db) => {
      const id = await sha256Hex(token);
      const now = passkeyNow(deps);
      const rows = await db
        .select({
          userId: authPasskeyRecoveryTokens.userId,
          expiresAt: authPasskeyRecoveryTokens.expiresAt,
        })
        .from(authPasskeyRecoveryTokens)
        .where(and(eq(authPasskeyRecoveryTokens.id, id), isNull(authPasskeyRecoveryTokens.usedAt)))
        .limit(1);
      const record = rows[0];
      if (record === undefined || record.expiresAt.getTime() <= now.getTime()) {
        throw new PasskeyError("passkey_recovery_invalid");
      }

      // The `used_at IS NULL` predicate is the single-use latch: a concurrent request that
      // already burned this token updates zero rows and fails here.
      const burned = await db
        .update(authPasskeyRecoveryTokens)
        .set({ usedAt: now })
        .where(and(eq(authPasskeyRecoveryTokens.id, id), isNull(authPasskeyRecoveryTokens.usedAt)))
        .returning({ userId: authPasskeyRecoveryTokens.userId });
      const userId = burned[0]?.userId;
      if (userId === undefined) throw new PasskeyError("passkey_recovery_invalid");

      const account = await db
        .select({ id: users.id, email: users.email, isService: users.isService })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      const user = account[0];
      if (user === undefined || user.isService === true) {
        throw new PasskeyError("passkey_recovery_invalid");
      }
      const credentials = await loadPasskeyDescriptors(db, user.id);
      return createRegistrationOptions(deps, db, {
        userId: user.id,
        email: user.email,
        purpose: "recover",
        credentials,
      });
    },
  );
}
