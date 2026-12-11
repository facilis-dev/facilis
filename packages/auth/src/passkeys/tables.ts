import { sql } from "drizzle-orm";
import { index, integer, pgPolicy, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { rlsForTable, tenantColumn } from "@facilis.dev/db";

import { users } from "../tables.ts";

/**
 * Passkey storage (D-20261206-passkey-authentication).
 *
 * Every table is app-scoped like the rest of auth (D-136): restrictive tenant isolation AND-ed
 * with the permissive "tenant scope present" policy, so the app role reaches a row only inside
 * the request's tenant. The protocol runs before a session on login/recovery, and those writes
 * go through the audited `ctx.system` elevation; RLS is the second boundary, not the first.
 */

const passkeysRls = rlsForTable({ tenantColumn: "tenant_id" });
const challengesRls = rlsForTable({ tenantColumn: "tenant_id" });
const recoveryCodesRls = rlsForTable({ tenantColumn: "tenant_id" });
const recoveryTokensRls = rlsForTable({ tenantColumn: "tenant_id" });

/**
 * One WebAuthn credential. `public_key` is the base64url COSE key the authenticator registered;
 * `counter` is the authenticator's signature counter, used to detect cloned credentials.
 * `credential_id` is globally unique, not per user: the browser sends only the id, so the
 * lookup that resolves a login is keyed by it.
 */
export const authPasskeys = pgTable(
  "auth_passkeys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    // JSON array of AuthenticatorTransport values, or null when the browser reported none.
    transports: text("transports"),
    aaguid: text("aaguid"),
    label: text("label"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at"),
    tenantId: tenantColumn(),
  },
  (table) => [
    index("auth_passkeys_user_idx").on(table.userId),
    ...passkeysRls.policies,
    pgPolicy("auth_passkeys_tenant_access", {
      for: "all",
      using: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
      withCheck: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
    }),
  ],
).enableRLS();

/**
 * One WebAuthn ceremony attempt: single use, five-minute TTL. The row key is
 * `sha256(random)` and the random value travels only in an HttpOnly cookie, so a scoped read
 * of this table yields no usable challenge. `user_id` is null for a discoverable login
 * (the account is not known until the assertion identifies the credential).
 */
export const authPasskeyChallenges = pgTable(
  "auth_passkey_challenges",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").notNull(),
    challenge: text("challenge").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
    tenantId: tenantColumn(),
  },
  (table) => [
    // The lazy purge on every new challenge deletes by (purpose, expires_at).
    index("auth_passkey_challenges_expires_idx").on(table.expiresAt),
    ...challengesRls.policies,
    pgPolicy("auth_passkey_challenges_tenant_access", {
      for: "all",
      using: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
      withCheck: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
    }),
  ],
).enableRLS();

/**
 * Break-glass recovery codes (D-20261206-passkey-authentication §4): ten per activation, single
 * use, stored as `sha256(code)`. The plaintext leaves the server exactly once, in the
 * activation response; losing the codes and every passkey is an operator reset.
 */
export const authPasskeyRecoveryCodes = pgTable(
  "auth_passkey_recovery_codes",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    usedAt: timestamp("used_at"),
    tenantId: tenantColumn(),
  },
  (table) => [
    // Disabling passkey-only looks up the user's unused codes; the primary key covers the hash.
    index("auth_passkey_recovery_codes_user_idx").on(table.userId),
    ...recoveryCodesRls.policies,
    pgPolicy("auth_passkey_recovery_codes_tenant_access", {
      for: "all",
      using: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
      withCheck: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
    }),
  ],
).enableRLS();

/**
 * Single-use email recovery tokens (D-20261207): `id` is `sha256(token)` and the token itself
 * travels only in the emailed link. Each row names the account it may recover, expires within
 * minutes and is burned when the registration options are issued, so a leaked mailbox archive
 * cannot replay an old link.
 */
export const authPasskeyRecoveryTokens = pgTable(
  "auth_passkey_recovery_tokens",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    tenantId: tenantColumn(),
  },
  (table) => [
    // Issuing a token deletes this user's expired rows; the index keeps that purge cheap.
    index("auth_passkey_recovery_tokens_user_idx").on(table.userId),
    ...recoveryTokensRls.policies,
    pgPolicy("auth_passkey_recovery_tokens_tenant_access", {
      for: "all",
      using: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
      withCheck: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
    }),
  ],
).enableRLS();

export type AuthPasskeyRow = typeof authPasskeys.$inferSelect;
export type NewAuthPasskeyRow = typeof authPasskeys.$inferInsert;
export type AuthPasskeyChallengeRow = typeof authPasskeyChallenges.$inferSelect;
export type NewAuthPasskeyChallengeRow = typeof authPasskeyChallenges.$inferInsert;
export type AuthPasskeyRecoveryCodeRow = typeof authPasskeyRecoveryCodes.$inferSelect;
export type NewAuthPasskeyRecoveryCodeRow = typeof authPasskeyRecoveryCodes.$inferInsert;
export type AuthPasskeyRecoveryTokenRow = typeof authPasskeyRecoveryTokens.$inferSelect;
export type NewAuthPasskeyRecoveryTokenRow = typeof authPasskeyRecoveryTokens.$inferInsert;
