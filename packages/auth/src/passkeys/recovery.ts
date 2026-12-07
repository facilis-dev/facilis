import { and, eq, isNull, sql } from "drizzle-orm";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/server";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { randomBytes, sha256Hex } from "../crypto.ts";
import { normalizeEmail } from "../email.ts";
import { verifyPassword } from "../password.ts";
import { users } from "../tables.ts";
import { countPasskeyCredentials, loadPasskeyDescriptors } from "./credentials.ts";
import {
  PASSKEY_RECOVERY_CODE_COUNT,
  PASSKEY_RECOVERY_TABLES,
  passkeyNow,
  runPasskeySystem,
  type PasskeyDeps,
  type PasskeyEnforcement,
} from "./deps.ts";
import { PasskeyError } from "./errors.ts";
import { createRegistrationOptions, type PasskeyOptionsResult } from "./options.ts";
import { authPasskeyRecoveryCodes } from "./tables.ts";

/**
 * Recovery codes and the passkey-only switch (D-20261206-passkey-authentication §3, §4).
 *
 * Recovery is a break-glass credential: ten single-use codes, stored as `sha256(code)` and
 * shown once. A code plus the email proves the account, registers a new passkey and turns
 * passkey-only off — the supported self-service escape from a lost authenticator. The password
 * gate lives here too: an account with a password must prove it to change the switch.
 */

// Crockford-style base32: no I, L, O or U, so a code read aloud is unambiguous. 32 symbols
// divide 256 evenly, so mapping a random byte with `% 32` is unbiased.
const RECOVERY_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const RECOVERY_CODE_LENGTH = 10;
const RECOVERY_CODE_PATTERN = new RegExp(`^[${RECOVERY_ALPHABET}]{${RECOVERY_CODE_LENGTH}}$`);

/** One code as `xxxxx-xxxxx`; the hyphen is display only and is stripped before hashing. */
export function generateRecoveryCodes(count = PASSKEY_RECOVERY_CODE_COUNT): string[] {
  const bytes = randomBytes(RECOVERY_CODE_LENGTH * count);
  const codes: string[] = [];
  for (let index = 0; index < count; index += 1) {
    let compact = "";
    for (let offset = 0; offset < RECOVERY_CODE_LENGTH; offset += 1) {
      const byte = bytes[index * RECOVERY_CODE_LENGTH + offset] ?? 0;
      compact += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length] ?? "";
    }
    codes.push(`${compact.slice(0, 5)}-${compact.slice(5)}`);
  }
  return codes;
}

/** Canonical form of a user-typed code (case/space/hyphen insensitive), or null if malformed. */
export function normalizeRecoveryCode(value: string): string | null {
  const compact = value.toLowerCase().replace(/[\s-]/g, "");
  if (!RECOVERY_CODE_PATTERN.test(compact)) return null;
  return `${compact.slice(0, 5)}-${compact.slice(5)}`;
}

/** The stored id: `sha256(canonical code)`, exactly like session ids and SSO state. */
export async function hashRecoveryCode(code: string): Promise<string | null> {
  const canonical = normalizeRecoveryCode(code);
  return canonical === null ? null : sha256Hex(canonical);
}

/**
 * Marks one unused code of this user as used. The `used_at IS NULL` predicate is the single-use
 * latch, so two concurrent requests cannot both consume the same code.
 */
export async function consumeRecoveryCode(
  db: PolicyScopedDatabase,
  userId: string,
  code: string,
  now: Date = new Date(),
): Promise<boolean> {
  const id = await hashRecoveryCode(code);
  if (id === null) return false;
  const updated = await db
    .update(authPasskeyRecoveryCodes)
    .set({ usedAt: now })
    .where(
      and(
        eq(authPasskeyRecoveryCodes.id, id),
        eq(authPasskeyRecoveryCodes.userId, userId),
        isNull(authPasskeyRecoveryCodes.usedAt),
      ),
    )
    .returning({ id: authPasskeyRecoveryCodes.id });
  return updated.length > 0;
}

export interface StartPasskeyRecoveryInput {
  readonly email: string;
  readonly recoveryCode: string;
}

/**
 * `POST /recover/options`: proves email + code, then issues REGISTRATION options for the new
 * passkey. The code is consumed here rather than at `/recover/verify` because the verify body is
 * `{ response }` (the contract never carries the code twice): consuming up front is what makes
 * the exact code single-use. An abandoned ceremony therefore costs one of the ten codes.
 */
export async function startPasskeyRecovery(
  deps: PasskeyDeps,
  input: StartPasskeyRecoveryInput,
): Promise<PasskeyOptionsResult<PublicKeyCredentialCreationOptionsJSON>> {
  return runPasskeySystem(
    deps,
    "auth:passkey:recover:options",
    PASSKEY_RECOVERY_TABLES,
    async (db) => {
      // An unknown address and a bad code answer identically: recovery must not be a probe.
      const rows = await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(sql`lower(${users.email}) = ${normalizeEmail(input.email)}`)
        .limit(1);
      const user = rows[0];
      if (user === undefined) throw new PasskeyError("passkey_recovery_invalid");
      if (!(await consumeRecoveryCode(db, user.id, input.recoveryCode, passkeyNow(deps)))) {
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

interface PasskeyUserState {
  readonly id: string;
  readonly passkeyOnly: boolean;
  readonly passwordHash: string | null;
}

async function loadUserState(
  db: PolicyScopedDatabase,
  userId: string,
): Promise<PasskeyUserState | null> {
  const rows = await db
    .select({ id: users.id, passkeyOnly: users.passkeyOnly, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0] ?? null;
}

export interface ActivatePasskeyOnlyInput {
  readonly userId: string;
  /** Required when the account still stores a password hash. */
  readonly password?: string;
}

export interface ActivatedPasskeyOnly {
  /** The plaintext codes: returned exactly once, never stored or logged. */
  readonly recoveryCodes: readonly string[];
}

/**
 * `POST /only`: refuses without a passkey (otherwise "only passkeys" is a one-way door), proves
 * the password when one exists, then rotates the code set and flips the flag.
 */
export async function activatePasskeyOnly(
  db: PolicyScopedDatabase,
  input: ActivatePasskeyOnlyInput,
  now: Date = new Date(),
): Promise<ActivatedPasskeyOnly> {
  const user = await loadUserState(db, input.userId);
  if (user === null) throw new PasskeyError("passkey_user_not_found");
  if (user.passkeyOnly) throw new PasskeyError("passkey_only_enabled");
  if ((await countPasskeyCredentials(db, input.userId)) === 0) {
    throw new PasskeyError("passkey_required");
  }
  if (user.passwordHash !== null) {
    if (
      input.password === undefined ||
      !(await verifyPassword(user.passwordHash, input.password))
    ) {
      throw new PasskeyError("invalid_password");
    }
  }

  const codes = generateRecoveryCodes();
  const hashes = await Promise.all(codes.map((code) => hashRecoveryCode(code)));
  const rows = hashes.filter((hash): hash is string => hash !== null);
  await db
    .delete(authPasskeyRecoveryCodes)
    .where(eq(authPasskeyRecoveryCodes.userId, input.userId));
  if (rows.length > 0) {
    await db
      .insert(authPasskeyRecoveryCodes)
      .values(rows.map((id) => ({ id, userId: input.userId, createdAt: now })));
  }
  await db.update(users).set({ passkeyOnly: true }).where(eq(users.id, input.userId));
  return { recoveryCodes: codes };
}

export interface DisablePasskeyOnlyInput {
  readonly userId: string;
  readonly password?: string;
  readonly recoveryCode?: string;
}

/**
 * `POST /only/disable`: a password account proves its password (the switch cannot be flipped by
 * a stolen session alone); an account with no password (SSO/provisioned) has only its recovery
 * codes, so it must present one.
 */
export async function disablePasskeyOnly(
  db: PolicyScopedDatabase,
  input: DisablePasskeyOnlyInput,
  now: Date = new Date(),
): Promise<void> {
  const user = await loadUserState(db, input.userId);
  if (user === null) throw new PasskeyError("passkey_user_not_found");
  if (!user.passkeyOnly) throw new PasskeyError("passkey_only_disabled");
  if (user.passwordHash !== null) {
    if (
      input.password === undefined ||
      !(await verifyPassword(user.passwordHash, input.password))
    ) {
      throw new PasskeyError("invalid_password");
    }
  } else {
    if (
      input.recoveryCode === undefined ||
      !(await consumeRecoveryCode(db, input.userId, input.recoveryCode, now))
    ) {
      throw new PasskeyError("passkey_recovery_invalid");
    }
  }
  await db.update(users).set({ passkeyOnly: false }).where(eq(users.id, input.userId));
}

/** What the password gate needs beyond the user row: the policy and the credential count. */
export interface PasswordLoginPolicy {
  readonly enforcement: PasskeyEnforcement;
  /** `countPasskeyCredentials(userId)` for this account. */
  readonly credentialCount: number;
}

/**
 * The app-owned password login calls this after `verifyPassword` and answers
 * `403 { code: "passkey_required" }` when it returns false (D-20261206 §8,
 * D-20261207-passkey-enforcement-and-email-recovery): the framework cannot intercept a project
 * route, so the gate is a documented contract of the template plus a test.
 *
 * The default policy is "off", so a project that upgrades the packages without touching its
 * login route keeps the per-user switch it already had. "all" also refuses an account with no
 * passkey: that deployment must offer the email recovery link (or provisioned credentials),
 * otherwise nobody can sign in.
 */
export function passwordLoginAllowed(
  user: { readonly passkeyOnly: boolean },
  policy: PasswordLoginPolicy = { enforcement: "off", credentialCount: 0 },
): boolean {
  if (user.passkeyOnly) return false;
  if (policy.enforcement === "all") return false;
  return !(policy.enforcement === "enrolled" && policy.credentialCount > 0);
}
