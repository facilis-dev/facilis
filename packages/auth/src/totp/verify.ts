import { and, eq, isNull, lt, or } from "drizzle-orm";

import type { UserRow } from "../tables.ts";
import {
  TOTP_LOGIN_TABLES,
  TOTP_RECOVERY_TABLES,
  runTotpSystem,
  totpNow,
  type TotpDeps,
} from "./deps.ts";
import { loadTotpCredential } from "./enrollment.ts";
import { TotpError } from "./errors.ts";
import { consumeTotpChallenge, loadChallengeUser, loadTotpChallenge } from "./login.ts";
import { hashTotpRecoveryCode, matchTotpStep, normalizeTotpRecoveryCode } from "./primitives.ts";
import { authTotpCredentials, authTotpRecoveryCodes } from "./tables.ts";

/**
 * The two anonymous steps of a password login that is waiting for its second factor
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * Both run inside the audited system elevation, because the account is not signed in until the
 * step succeeds: the challenge cookie names the attempt, the row is single use, and the caller
 * starts the session only after these resolve.
 */

export interface TotpVerifyInput {
  /** The plaintext random from the challenge cookie; null when the request carries none. */
  readonly challengeId: string | null;
  readonly code: string;
}

export interface VerifiedTotpLogin {
  readonly user: UserRow;
}

/**
 * Verifies a TOTP code against the challenge's account. The challenge is consumed only after
 * the code verifies: a typo stays retryable for the five-minute TTL, while the route rate limit
 * bounds how many guesses one client gets.
 */
export async function verifyTotpLogin(
  deps: TotpDeps,
  input: TotpVerifyInput,
): Promise<VerifiedTotpLogin> {
  return runTotpSystem(deps, "auth:totp:login:verify", TOTP_LOGIN_TABLES, async (db) => {
    const challenge = await loadTotpChallenge(deps, db, input.challengeId);
    const credential = await loadTotpCredential(db, challenge.userId);
    if (credential === null || credential.confirmedAt === null) {
      throw new TotpError("totp_not_enrolled");
    }
    const step = await matchTotpStep(credential.secret, input.code, totpNow(deps).getTime());
    if (step === null) throw new TotpError("totp_verification_failed");

    // Claim the step atomically: a code (and its whole +/-1 window) is accepted once per account,
    // so replaying an observed code on a fresh challenge changes nothing. Zero rows means the
    // step was already used, and the answer is the same totp_verification_failed (no oracle).
    const claimed = await db
      .update(authTotpCredentials)
      .set({ lastUsedStep: step })
      .where(
        and(
          eq(authTotpCredentials.userId, challenge.userId),
          or(isNull(authTotpCredentials.lastUsedStep), lt(authTotpCredentials.lastUsedStep, step)),
        ),
      )
      .returning({ userId: authTotpCredentials.userId });
    if (claimed.length === 0) throw new TotpError("totp_verification_failed");

    const user = await loadChallengeUser(db, challenge.userId);
    await consumeTotpChallenge(deps, db, challenge);
    return { user };
  });
}

/**
 * Consumes one recovery code and starts the login. A code is marked used with a conditional
 * update (never deleted), so a replay finds no unused row and the same response is returned
 * whether the code was unknown or already spent.
 */
export async function recoverWithRecoveryCode(
  deps: TotpDeps,
  input: TotpVerifyInput,
): Promise<VerifiedTotpLogin> {
  return runTotpSystem(deps, "auth:totp:login:recover", TOTP_RECOVERY_TABLES, async (db) => {
    const challenge = await loadTotpChallenge(deps, db, input.challengeId);
    const hash = await recoveryHash(input.code);
    const now = totpNow(deps);
    const rows = await db
      .select({ id: authTotpRecoveryCodes.id })
      .from(authTotpRecoveryCodes)
      .where(
        and(
          eq(authTotpRecoveryCodes.userId, challenge.userId),
          eq(authTotpRecoveryCodes.codeHash, hash),
          isNull(authTotpRecoveryCodes.usedAt),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (row === undefined) throw new TotpError("totp_recovery_invalid");
    const used = await db
      .update(authTotpRecoveryCodes)
      .set({ usedAt: now })
      .where(and(eq(authTotpRecoveryCodes.id, row.id), isNull(authTotpRecoveryCodes.usedAt)))
      .returning({ id: authTotpRecoveryCodes.id });
    if (used.length === 0) throw new TotpError("totp_recovery_invalid");
    const user = await loadChallengeUser(db, challenge.userId);
    await consumeTotpChallenge(deps, db, challenge);
    return { user };
  });
}

/** An empty input must never hash to the stored digest of some other empty string. */
async function recoveryHash(code: string): Promise<string> {
  if (normalizeTotpRecoveryCode(code).length === 0) {
    throw new TotpError("totp_recovery_invalid");
  }
  return hashTotpRecoveryCode(code);
}
