import type { PolicyScopedDatabase } from "@facilis.dev/db";

import type { SystemRunner } from "../sso/contracts.ts";

/**
 * Injected dependencies of the passkey flows (D-20261206-passkey-authentication).
 *
 * The module never imports a raw database client: a session-bound call uses `db` (the request's
 * policy-scoped handle) and a ceremony that runs before a session uses `system`, the audited
 * elevation `defineAuthorizedHandler` provides. `publicOrigin` is resolved by the HTTP layer
 * (FACILIS_PUBLIC_ORIGIN or the request origin) because auth cannot see the request.
 */

export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const PASSKEY_RECOVERY_CODE_COUNT = 10;
/** A recovery link lives minutes, not hours: it is a bearer credential delivered by email. */
export const PASSKEY_RECOVERY_EMAIL_TTL_MS = 15 * 60 * 1000;

export const PASSKEY_PURPOSES = ["register", "login", "recover"] as const;
export type PasskeyPurpose = (typeof PASSKEY_PURPOSES)[number];

/** Mirrors the core `auth.passkeys.enforcement` policy without importing core (cycle). */
export const PASSKEY_ENFORCEMENTS = ["off", "enrolled", "all"] as const;
export type PasskeyEnforcement = (typeof PASSKEY_ENFORCEMENTS)[number];

/** Tables a login ceremony touches; a non-empty subset of the route's `dbTables`. */
export const PASSKEY_LOGIN_TABLES = ["auth_passkey_challenges", "auth_passkeys", "users"] as const;

/** Tables a recovery ceremony touches. */
export const PASSKEY_RECOVERY_TABLES = [
  "auth_passkey_challenges",
  "auth_passkeys",
  "auth_passkey_recovery_codes",
  "users",
] as const;

/** Tables an emailed recovery link touches: the code set is not involved. */
export const PASSKEY_EMAIL_RECOVERY_TABLES = [
  ...PASSKEY_RECOVERY_TABLES,
  "auth_passkey_recovery_tokens",
] as const;

/**
 * The `config.auth.passkeys` slice this package needs, described structurally for the same
 * reason as the SSO contracts: @facilis.dev/core depends on @facilis.dev/auth (the route wrapper
 * imports the RBAC helpers), so auth cannot import core without a package cycle. The core
 * schema is the single validator; this interface is the consumer's view of it.
 */
export interface PasskeyConfigLike {
  readonly enabled: boolean;
  readonly rpName: string;
  readonly rpId: string | undefined;
  readonly origins: readonly string[];
  readonly enforcement: PasskeyEnforcement;
}

export interface PasskeyDeps {
  /** `config.auth.passkeys` after defaults. */
  readonly config: PasskeyConfigLike;
  /** Deployment origin (FACILIS_PUBLIC_ORIGIN or the request origin), path irrelevant. */
  readonly publicOrigin: string;
  /** Session-bound, policy-scoped handle for the authenticated endpoints. */
  readonly db: PolicyScopedDatabase;
  /** Audited elevation for the login/recovery endpoints, which have no session. */
  readonly system: SystemRunner;
  /** Injectable clock for tests; defaults to the wall clock. */
  readonly now?: () => Date;
}

export function passkeyNow(deps: PasskeyDeps): Date {
  return deps.now?.() ?? new Date();
}

/**
 * Runs one ceremony step inside the audited system elevation. The reason is fixed text: the
 * elevation audit is read by operators, and no challenge or credential value may reach it.
 */
export function runPasskeySystem<T>(
  deps: PasskeyDeps,
  operation: string,
  tables: readonly string[],
  fn: (db: PolicyScopedDatabase) => Promise<T>,
): Promise<T> {
  return deps.system(
    {
      actor: "system:auth:passkey",
      operation,
      reason: "The passkey ceremony runs before a session exists.",
      tables,
    },
    fn,
  );
}
