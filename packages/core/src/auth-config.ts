import { z } from "zod";

import { DEFAULT_SERVICE_ACCOUNT_EMAILS } from "@facilis.dev/auth";

import {
  apiClientsSchema,
  type FacilisApiClientsConfig,
  type FacilisApiClientsConfigInput,
} from "./api-clients-config.ts";
import {
  facilisEmailVerificationConfigSchema,
  type FacilisEmailVerificationConfig,
  type FacilisEmailVerificationConfigInput,
} from "./verification-config.ts";
import {
  passkeysConfigSchema,
  type FacilisPasskeysConfig,
  type FacilisPasskeysConfigInput,
} from "./passkeys-config.ts";
import {
  ssoConfigSchema,
  type FacilisSsoConfig,
  type FacilisSsoConfigInput,
} from "./sso-config.ts";
import {
  totpConfigSchema,
  type FacilisTotpConfig,
  type FacilisTotpConfigInput,
} from "./totp-config.ts";

/**
 * The `auth` section of `facilis.config.ts`: its type and the schema that validates it.
 *
 * Split from `config.ts` to keep that module under the file-length limit. It carries the
 * service accounts (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role),
 * which are the deployment's elevation identities: emails only, because they are not
 * credentials and the rows themselves are created by the release artifact's seed statements.
 */

/** Emails of the framework's service accounts; they are identities, never credentials. */
export interface FacilisServiceAccountsConfig {
  readonly system: string;
  readonly jobs: string;
}

/** Authored form: every account keeps a framework default when omitted. */
export type FacilisServiceAccountsConfigInput = Partial<FacilisServiceAccountsConfig>;

// The framework defaults ship with the package; a project overrides them only to match its
// own naming. Both fields default individually so a project can rename one and keep the other.
const serviceAccountsSchema = z
  .object({
    system: z.string().min(1).default(DEFAULT_SERVICE_ACCOUNT_EMAILS.system),
    jobs: z.string().min(1).default(DEFAULT_SERVICE_ACCOUNT_EMAILS.jobs),
  })
  .default({
    system: DEFAULT_SERVICE_ACCOUNT_EMAILS.system,
    jobs: DEFAULT_SERVICE_ACCOUNT_EMAILS.jobs,
  });

/** The resolved `auth` block: everything has a default except the role declaration itself. */
export interface FacilisAuthConfig {
  readonly permissions: readonly string[];
  /** Role name → permission names. `"*"` is only valid here, as "every declared permission". */
  readonly roles: Readonly<Record<string, readonly string[]>>;
  readonly defaultRole: string;
  readonly sessionDurationMs: number;
  /** Service-account emails (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role). */
  readonly serviceAccounts: FacilisServiceAccountsConfig;
  /** External identity providers (D-120); `providers: []` when the app uses passwords only. */
  readonly sso: FacilisSsoConfig;
  /** Email verification for password accounts (D-156); disabled by default. */
  readonly verification: FacilisEmailVerificationConfig;
  /** Bearer-token API clients (V3a): opt-in, with a token lifetime. */
  readonly apiClients: FacilisApiClientsConfig;
  /** WebAuthn first-factor credentials (D-20261206-passkey-authentication); off by default. */
  readonly passkeys: FacilisPasskeysConfig;
  /** TOTP second factor for password logins (D-20261211-totp-is-the-second-factor); off by default. */
  readonly totp: FacilisTotpConfig;
}

/** The authored `auth` block: only the role declaration is required. */
export interface FacilisAuthConfigInput {
  readonly permissions?: readonly string[];
  readonly roles?: Readonly<Record<string, readonly string[]>>;
  readonly defaultRole: string;
  readonly sessionDurationMs?: number;
  /** Service-account emails; every account keeps a framework default when omitted. */
  readonly serviceAccounts?: FacilisServiceAccountsConfigInput;
  /** External identity providers (D-120); every key has a default. */
  readonly sso?: FacilisSsoConfigInput;
  /** Email verification for password accounts (D-156); every key has a default. */
  readonly verification?: FacilisEmailVerificationConfigInput;
  /** Bearer-token API clients (V3a); optional, disabled by default. */
  readonly apiClients?: FacilisApiClientsConfigInput;
  /** WebAuthn passkeys (D-20261206-passkey-authentication); every key has a default. */
  readonly passkeys?: FacilisPasskeysConfigInput;
  /** TOTP second factor for password logins (D-20261211); every key has a default. */
  readonly totp?: FacilisTotpConfigInput;
}

// Session duration is a safe default (one week, matching SPEC §8.4.1's example); everything
// security-relevant (roles, permissions, default role) stays required so it is never implicit.
const DEFAULT_SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7;

export const authSchema = z.strictObject({
  permissions: z.array(z.string().min(1)).default([]),
  roles: z.record(z.string().min(1), z.array(z.string().min(1))).default({}),
  defaultRole: z.string().min(1),
  sessionDurationMs: z.number().int().positive().default(DEFAULT_SESSION_DURATION_MS),
  serviceAccounts: serviceAccountsSchema,
  sso: ssoConfigSchema,
  verification: facilisEmailVerificationConfigSchema,
  apiClients: apiClientsSchema,
  passkeys: passkeysConfigSchema,
  totp: totpConfigSchema,
});
