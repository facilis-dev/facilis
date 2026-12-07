import { and, asc, eq } from "drizzle-orm";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { PasskeyError } from "./errors.ts";
import type { PasskeyCredentialDescriptor } from "./options.ts";
import { parseTransports } from "./verify.ts";
import { authPasskeys, type AuthPasskeyRow } from "./tables.ts";

/**
 * Credential management for the account settings UI (D-20261206-passkey-authentication).
 *
 * Every function runs on the request's policy-scoped handle and filters by `userId`, so a
 * credential id from another account reads as "not found" without a second visibility rule.
 * The last-credential guard is unconditional: deleting the only passkey would leave a
 * passkey-only account (and the UI's "add a passkey" flow) with nothing to fall back on.
 */

export interface PasskeyCredentialSummary {
  /** The `auth_passkeys.id` row id, the key the UI uses for rename/delete. */
  readonly id: string;
  readonly label: string | null;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
  readonly transports: readonly string[] | null;
}

export function summarizePasskeyCredential(row: AuthPasskeyRow): PasskeyCredentialSummary {
  return {
    id: row.id,
    label: row.label,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    transports: parseTransports(row.transports),
  };
}

/** Newest last, so the settings list reads in registration order. */
export async function listPasskeyCredentials(
  db: PolicyScopedDatabase,
  userId: string,
): Promise<PasskeyCredentialSummary[]> {
  const rows = await db
    .select()
    .from(authPasskeys)
    .where(eq(authPasskeys.userId, userId))
    .orderBy(asc(authPasskeys.createdAt));
  return rows.map(summarizePasskeyCredential);
}

/** The descriptors `generateRegistrationOptions` excludes: one per credential already registered. */
export async function loadPasskeyDescriptors(
  db: PolicyScopedDatabase,
  userId: string,
): Promise<PasskeyCredentialDescriptor[]> {
  const rows = await db
    .select({ credentialId: authPasskeys.credentialId, transports: authPasskeys.transports })
    .from(authPasskeys)
    .where(eq(authPasskeys.userId, userId));
  return rows.map((row) => ({
    credentialId: row.credentialId,
    transports: parseTransports(row.transports),
  }));
}

/** How many credentials the account has: the fact `enforcement: "enrolled"` keys on. */
export async function countPasskeyCredentials(
  db: PolicyScopedDatabase,
  userId: string,
): Promise<number> {
  const rows = await db
    .select({ id: authPasskeys.id })
    .from(authPasskeys)
    .where(eq(authPasskeys.userId, userId));
  return rows.length;
}

/** Renames one credential; `null` means the id is not one of this user's credentials. */
export async function renamePasskeyCredential(
  db: PolicyScopedDatabase,
  userId: string,
  credentialId: string,
  label: string,
): Promise<PasskeyCredentialSummary | null> {
  const trimmed = label.trim();
  const updated = await db
    .update(authPasskeys)
    .set({ label: trimmed.length === 0 ? null : trimmed })
    .where(and(eq(authPasskeys.id, credentialId), eq(authPasskeys.userId, userId)))
    .returning();
  const row = updated[0];
  return row === undefined ? null : summarizePasskeyCredential(row);
}

/**
 * Deletes one credential. `false` means the id is not one of this user's credentials; the
 * last remaining credential is refused with `passkey_last_credential`.
 */
export async function deletePasskeyCredential(
  db: PolicyScopedDatabase,
  userId: string,
  credentialId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: authPasskeys.id })
    .from(authPasskeys)
    .where(eq(authPasskeys.userId, userId));
  if (!rows.some((row) => row.id === credentialId)) return false;
  if (rows.length <= 1) throw new PasskeyError("passkey_last_credential");
  await db
    .delete(authPasskeys)
    .where(and(eq(authPasskeys.id, credentialId), eq(authPasskeys.userId, userId)));
  return true;
}
