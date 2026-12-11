import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { rlsForTable, tenantColumn } from "@facilis.dev/db";

import { users } from "../tables.ts";

/**
 * TOTP storage (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * All three tables are app-scoped exactly like auth_passkeys (D-136): restrictive tenant
 * isolation AND-ed with the permissive "tenant scope present" policy, so the app role reaches a
 * row only inside the request's tenant. The login-time challenge runs before a session and
 * writes through the audited system elevation; RLS is the second boundary, not the first.
 */

const credentialsRls = rlsForTable({ tenantColumn: "tenant_id" });
const recoveryCodesRls = rlsForTable({ tenantColumn: "tenant_id" });
const challengesRls = rlsForTable({ tenantColumn: "tenant_id" });

/**
 * One TOTP credential per account: the base32 secret plus the enrollment state. A row without
 * confirmed_at is an enrollment in flight: it can be replaced by a new /enroll/start, and it
 * never makes a login challenge (only a confirmed secret does).
 */
export const authTotpCredentials = pgTable(
  "auth_totp_credentials",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    // The RFC 6238 shared secret in base32. It is a bearer credential: the table is RLS-scoped
    // for exactly that reason, and confirmation is what makes it usable at login.
    secret: text("secret").notNull(),
    confirmedAt: timestamp("confirmed_at"),
    // The step index of the last accepted code (confirmation or login). A code is accepted only
    // when its step is strictly greater, which is what stops a replay inside the +/-1 window.
    lastUsedStep: integer("last_used_step"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    tenantId: tenantColumn(),
  },
  () => [
    ...credentialsRls.policies,
    pgPolicy("auth_totp_credentials_tenant_access", {
      for: "all",
      using: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
      withCheck: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
    }),
  ],
).enableRLS();

/**
 * Single-use recovery codes: ten per confirmation, stored as sha256(normalized code). The
 * plaintext leaves the server once, in the /enroll/confirm response; a used row keeps its
 * used_at so reusing a code is a lookup miss rather than a deletion race.
 */
export const authTotpRecoveryCodes = pgTable(
  "auth_totp_recovery_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    tenantId: tenantColumn(),
  },
  (table) => [
    // Recovery looks the presented code up by hash; the unique index also stops a duplicate
    // code from ever existing for one user.
    uniqueIndex("auth_totp_recovery_codes_hash_idx").on(table.codeHash),
    index("auth_totp_recovery_codes_user_idx").on(table.userId),
    ...recoveryCodesRls.policies,
    pgPolicy("auth_totp_recovery_codes_tenant_access", {
      for: "all",
      using: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
      withCheck: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
    }),
  ],
).enableRLS();

/**
 * One challenge step: issued after the password verified, single use and five minutes long.
 * The row key is sha256(random) and only the random travels, in an HttpOnly cookie, so a
 * scoped read of this table yields no usable cookie value. consumed_at is set by the step that
 * used the row, which is what makes a replay impossible even if two requests race.
 */
export const authTotpChallenges = pgTable(
  "auth_totp_challenges",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at").notNull(),
    consumedAt: timestamp("consumed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    tenantId: tenantColumn(),
  },
  (table) => [
    // Issuing a challenge purges the expired rows: the index keeps that lazy sweep cheap.
    index("auth_totp_challenges_expires_idx").on(table.expiresAt),
    index("auth_totp_challenges_user_idx").on(table.userId),
    ...challengesRls.policies,
    pgPolicy("auth_totp_challenges_tenant_access", {
      for: "all",
      using: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
      withCheck: sql`nullif(current_setting('app.tenant_id', true), '') IS NOT NULL`,
    }),
  ],
).enableRLS();

export type AuthTotpCredentialRow = typeof authTotpCredentials.$inferSelect;
export type NewAuthTotpCredentialRow = typeof authTotpCredentials.$inferInsert;
export type AuthTotpRecoveryCodeRow = typeof authTotpRecoveryCodes.$inferSelect;
export type NewAuthTotpRecoveryCodeRow = typeof authTotpRecoveryCodes.$inferInsert;
export type AuthTotpChallengeRow = typeof authTotpChallenges.$inferSelect;
export type NewAuthTotpChallengeRow = typeof authTotpChallenges.$inferInsert;
