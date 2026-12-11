import { and, eq, isNull, lte } from "drizzle-orm";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { randomToken, sha256Hex } from "../crypto.ts";
import { users, type UserRow } from "../tables.ts";
import {
  TOTP_CHALLENGE_TTL_MS,
  TOTP_LOGIN_TABLES,
  runTotpSystem,
  totpNow,
  type TotpConfigLike,
  type TotpDeps,
} from "./deps.ts";
import { TotpError } from "./errors.ts";
import { authTotpChallenges } from "./tables.ts";

/**
 * The password-login gate and the challenge step
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * The gate is a pure function of the config and the account state so the app login route and its
 * tests share one decision: "session" is today's behaviour, "challenge" issues the second step,
 * "enrollment_required" refuses with a stable code. Passkey and SSO logins never call it.
 */

/** The cookie value is base64url of 32 bytes: exactly 43 characters, no padding. */
const CHALLENGE_COOKIE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type TotpLoginGate =
  | { readonly action: "session" }
  | { readonly action: "challenge" }
  | { readonly action: "enrollment_required" };

/**
 * Decides what a verified password login does next. A confirmed credential always challenges;
 * the "required" policy additionally refuses an account that never enrolled, instead of letting
 * it in with the password alone. A disabled feature is always "session".
 */
export function totpLoginGate(config: TotpConfigLike, hasConfirmed: boolean): TotpLoginGate {
  if (!config.enabled) return { action: "session" };
  if (hasConfirmed) return { action: "challenge" };
  return config.enforcement === "required"
    ? { action: "enrollment_required" }
    : { action: "session" };
}

/**
 * Issues the single-use challenge after the password verified, inside the audited system
 * elevation (there is no session yet). Returns the cookie value; the row keeps only its hash.
 */
export function beginTotpChallenge(deps: TotpDeps, userId: string): Promise<string> {
  return runTotpSystem(deps, "auth:totp:challenge", TOTP_LOGIN_TABLES, async (db) => {
    const now = totpNow(deps);
    // The lazy sweep keeps the table proportional to the logins in flight, with no sweeper.
    await db.delete(authTotpChallenges).where(lte(authTotpChallenges.expiresAt, now));
    const cookieValue = randomToken(32);
    await db.insert(authTotpChallenges).values({
      id: await sha256Hex(cookieValue),
      userId,
      createdAt: now,
      expiresAt: new Date(now.getTime() + TOTP_CHALLENGE_TTL_MS),
    });
    return cookieValue;
  });
}

export interface LoadedTotpChallenge {
  readonly id: string;
  readonly userId: string;
  readonly expiresAt: Date;
}

/**
 * Resolves the cookie to an unconsumed, unexpired row. A missing, malformed or already used
 * cookie is the same totp_challenge_invalid: the distinction would only help an attacker.
 */
export async function loadTotpChallenge(
  deps: TotpDeps,
  db: PolicyScopedDatabase,
  cookieValue: string | null,
): Promise<LoadedTotpChallenge> {
  if (cookieValue === null || !CHALLENGE_COOKIE_PATTERN.test(cookieValue)) {
    throw new TotpError("totp_challenge_invalid");
  }
  const rows = await db
    .select({
      id: authTotpChallenges.id,
      userId: authTotpChallenges.userId,
      expiresAt: authTotpChallenges.expiresAt,
      consumedAt: authTotpChallenges.consumedAt,
    })
    .from(authTotpChallenges)
    .where(eq(authTotpChallenges.id, await sha256Hex(cookieValue)))
    .limit(1);
  const row = rows[0];
  if (row === undefined || row.consumedAt !== null) throw new TotpError("totp_challenge_invalid");
  if (row.expiresAt.getTime() <= totpNow(deps).getTime()) {
    throw new TotpError("totp_challenge_expired");
  }
  return { id: row.id, userId: row.userId, expiresAt: row.expiresAt };
}

/**
 * Marks the challenge used with a conditional update: two requests racing on the same cookie
 * both verified, but only one consumes the row, so only one session is issued.
 */
export async function consumeTotpChallenge(
  deps: TotpDeps,
  db: PolicyScopedDatabase,
  challenge: LoadedTotpChallenge,
): Promise<void> {
  const consumed = await db
    .update(authTotpChallenges)
    .set({ consumedAt: totpNow(deps) })
    .where(and(eq(authTotpChallenges.id, challenge.id), isNull(authTotpChallenges.consumedAt)))
    .returning({ id: authTotpChallenges.id });
  if (consumed.length === 0) throw new TotpError("totp_challenge_invalid");
}

/** The account a verified challenge names; a vanished row is an unauthorized session. */
export async function loadChallengeUser(
  db: PolicyScopedDatabase,
  userId: string,
): Promise<UserRow> {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const user = rows[0];
  if (user === undefined) throw new TotpError("totp_user_not_found");
  return user;
}
