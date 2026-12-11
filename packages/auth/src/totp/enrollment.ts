import { and, eq, isNull } from "drizzle-orm";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { verifyPassword } from "../password.ts";
import { users } from "../tables.ts";
import { totpNow, type TotpDeps } from "./deps.ts";
import { TotpError } from "./errors.ts";
import {
  buildOtpauthUri,
  generateTotpRecoveryCodes,
  generateTotpSecret,
  hashTotpRecoveryCode,
  matchTotpStep,
} from "./primitives.ts";
import { authTotpCredentials, authTotpRecoveryCodes } from "./tables.ts";

/**
 * Enrollment, confirmation and disabling (D-20261211-totp-is-the-second-factor).
 *
 * Every function runs on the request's policy-scoped handle: the user is signed in, so RLS
 * already restricts the rows to their tenant. Enrollment is the only place the plaintext secret
 * is returned, and confirmation the only place the plaintext recovery codes are.
 */

export interface TotpEnrollmentStart {
  /** The base32 secret the user types into (or scans with) their authenticator. */
  readonly secret: string;
  /** The otpauth:// URI the QR code encodes. */
  readonly otpauthUri: string;
}

/**
 * Creates or replaces the unconfirmed secret. A confirmed credential is never silently
 * replaced: disabling (which re-authenticates) is the only way to change it.
 */
export async function startTotpEnrollment(
  deps: TotpDeps,
  db: PolicyScopedDatabase,
  userId: string,
): Promise<TotpEnrollmentStart> {
  const userRows = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const user = userRows[0];
  if (user === undefined) throw new TotpError("totp_user_not_found");

  const existing = await loadTotpCredential(db, userId);
  if (existing !== null && existing.confirmedAt !== null) {
    throw new TotpError("totp_already_enrolled");
  }

  const secret = generateTotpSecret();
  const now = totpNow(deps);
  if (existing === null) {
    await db.insert(authTotpCredentials).values({ userId, secret, createdAt: now });
  } else {
    await db
      .update(authTotpCredentials)
      .set({ secret, createdAt: now, confirmedAt: null })
      .where(eq(authTotpCredentials.userId, userId));
  }
  return { secret, otpauthUri: buildOtpauthUri({ secret, account: user.email }) };
}

export interface ConfirmTotpEnrollmentInput {
  readonly userId: string;
  readonly code: string;
}

export interface ConfirmedTotpEnrollment {
  /** The one-time plaintext codes; the server keeps only their SHA-256 hashes. */
  readonly recoveryCodes: readonly string[];
}

/**
 * Proves the secret with one generated code, then issues the recovery codes. The conditional
 * update is what makes confirmation single use even if two requests race with the same code.
 */
export async function confirmTotpEnrollment(
  deps: TotpDeps,
  db: PolicyScopedDatabase,
  input: ConfirmTotpEnrollmentInput,
): Promise<ConfirmedTotpEnrollment> {
  const credential = await loadTotpCredential(db, input.userId);
  if (credential === null) throw new TotpError("totp_not_enrolled");
  if (credential.confirmedAt !== null) throw new TotpError("totp_already_enrolled");

  const now = totpNow(deps);
  const step = await matchTotpStep(credential.secret, input.code, now.getTime());
  if (step === null) throw new TotpError("totp_verification_failed");
  const confirmed = await db
    .update(authTotpCredentials)
    // The confirmation step is claimed too: the same code cannot be replayed as a login.
    .set({ confirmedAt: now, lastUsedStep: step })
    .where(
      and(eq(authTotpCredentials.userId, input.userId), isNull(authTotpCredentials.confirmedAt)),
    )
    .returning({ userId: authTotpCredentials.userId });
  if (confirmed.length === 0) throw new TotpError("totp_already_enrolled");

  // A confirmation replaces the whole recovery set: stale codes from an earlier enrollment must
  // not survive into the new one.
  const codes = generateTotpRecoveryCodes();
  const hashes = await Promise.all(codes.map((code) => hashTotpRecoveryCode(code)));
  await db.delete(authTotpRecoveryCodes).where(eq(authTotpRecoveryCodes.userId, input.userId));
  await db
    .insert(authTotpRecoveryCodes)
    .values(hashes.map((codeHash) => ({ userId: input.userId, codeHash, createdAt: now })));
  return { recoveryCodes: codes };
}

export interface DisableTotpInput {
  readonly userId: string;
  readonly password: string;
}

/**
 * Disabling re-authenticates with the current password (the decision requires it) and deletes
 * the secret with its recovery codes. A passkey-only account cannot supply that proof: refusing
 * it is the D-20261207 posture, and the client explains the passkey path instead.
 */
export async function disableTotp(
  deps: TotpDeps,
  db: PolicyScopedDatabase,
  input: DisableTotpInput,
): Promise<void> {
  const userRows = await db
    .select({ passwordHash: users.passwordHash, passkeyOnly: users.passkeyOnly })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1);
  const user = userRows[0];
  if (user === undefined) throw new TotpError("totp_user_not_found");
  if (user.passkeyOnly) throw new TotpError("totp_passkey_only");
  if (user.passwordHash === null) throw new TotpError("totp_password_not_set");
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    throw new TotpError("invalid_password");
  }
  // Fail before deleting anything when there is nothing to disable: the client would otherwise
  // show "disabled" for a state it never had.
  if ((await loadTotpCredential(db, input.userId)) === null) {
    throw new TotpError("totp_not_enrolled");
  }
  await db.delete(authTotpRecoveryCodes).where(eq(authTotpRecoveryCodes.userId, input.userId));
  await db.delete(authTotpCredentials).where(eq(authTotpCredentials.userId, input.userId));
}

export interface TotpStatus {
  readonly enabled: boolean;
  readonly confirmedAt: Date | null;
}

/** The settings surface: whether a confirmed credential exists, and since when. */
export async function totpStatus(db: PolicyScopedDatabase, userId: string): Promise<TotpStatus> {
  const credential = await loadTotpCredential(db, userId);
  return {
    enabled: credential !== null && credential.confirmedAt !== null,
    confirmedAt: credential?.confirmedAt ?? null,
  };
}

/** Whether the account has a confirmed credential: the fact the login gate keys on. */
export async function hasConfirmedTotp(db: PolicyScopedDatabase, userId: string): Promise<boolean> {
  const credential = await loadTotpCredential(db, userId);
  return credential !== null && credential.confirmedAt !== null;
}

/** The account's single credential row, or null. Filtered by userId, never by secret. */
export async function loadTotpCredential(
  db: PolicyScopedDatabase,
  userId: string,
): Promise<{ secret: string; confirmedAt: Date | null; lastUsedStep: number | null } | null> {
  const rows = await db
    .select({
      secret: authTotpCredentials.secret,
      confirmedAt: authTotpCredentials.confirmedAt,
      lastUsedStep: authTotpCredentials.lastUsedStep,
    })
    .from(authTotpCredentials)
    .where(eq(authTotpCredentials.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}
