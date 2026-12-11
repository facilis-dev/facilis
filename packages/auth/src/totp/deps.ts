import type { PolicyScopedDatabase } from "@facilis.dev/db";

import type { SystemRunner } from "../sso/contracts.ts";

/**
 * Injected dependencies of the TOTP flows (D-20261211-totp-is-the-second-factor).
 *
 * Enrollment runs on the request's policy-scoped handle (the caller has a session); the login
 * challenge, verification and recovery run before a session, so they use `system`, the audited
 * elevation defineAuthorizedHandler provides. The module never imports a raw database client.
 */

export const TOTP_CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** Mirrors the core auth.totp.enforcement policy without importing core (cycle). */
export const TOTP_ENFORCEMENTS = ["off", "required"] as const;
export type TotpEnforcement = (typeof TOTP_ENFORCEMENTS)[number];

/** Tables enrollment and confirmation touch; a subset of the route's dbTables. */
export const TOTP_ENROLLMENT_TABLES = [
  "auth_totp_credentials",
  "auth_totp_recovery_codes",
] as const;

/** Tables a password-login challenge touches. */
export const TOTP_LOGIN_TABLES = [
  "auth_totp_challenges",
  "auth_totp_credentials",
  "users",
] as const;

/** Tables a recovery-code login touches: the credential row is not read, the codes are. */
export const TOTP_RECOVERY_TABLES = [
  "auth_totp_challenges",
  "auth_totp_recovery_codes",
  "users",
] as const;

/**
 * The config.auth.totp slice this package needs, described structurally for the same reason as
 * the passkey and SSO contracts: @facilis.dev/core depends on @facilis.dev/auth, so auth cannot
 * import core without a package cycle. The core schema is the single validator.
 */
export interface TotpConfigLike {
  readonly enabled: boolean;
  readonly enforcement: TotpEnforcement;
}

export interface TotpDeps {
  /** config.auth.totp after defaults. */
  readonly config: TotpConfigLike;
  /** Session-bound, policy-scoped handle for the authenticated endpoints. */
  readonly db: PolicyScopedDatabase;
  /** Audited elevation for the login and recovery endpoints, which have no session. */
  readonly system: SystemRunner;
  /** Injectable clock for tests; defaults to the wall clock. */
  readonly now?: () => Date;
}

export function totpNow(deps: TotpDeps): Date {
  return deps.now?.() ?? new Date();
}

/**
 * Runs one login-time step inside the audited system elevation. The reason is fixed text: the
 * elevation audit is read by operators, and no secret, code or challenge value may reach it.
 */
export function runTotpSystem<T>(
  deps: TotpDeps,
  operation: string,
  tables: readonly string[],
  fn: (db: PolicyScopedDatabase) => Promise<T>,
): Promise<T> {
  return deps.system(
    {
      actor: "system:auth:totp",
      operation,
      reason: "The TOTP challenge step runs before a session exists.",
      tables,
    },
    fn,
  );
}
