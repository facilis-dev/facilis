// Re-exports of the facilis.config.ts section schemas and types (SPEC §7.1).
//
// They live in their own module so config.ts stays under the 300-line production limit as
// sections are added; config.ts re-exports this file, so every import path is unchanged.

export { DEFAULT_LOGGING_CONFIG, facilisLoggingConfigSchema } from "./logging-config.ts";
export type { FacilisLoggingConfig, FacilisLoggingConfigInput } from "./logging-config.ts";
export {
  DEFAULT_SSO_CONFIG,
  SSO_PROVIDER_KINDS,
  ssoConfigSchema,
  ssoProviderSchema,
} from "./sso-config.ts";
export type {
  FacilisSsoConfig,
  FacilisSsoConfigInput,
  FacilisSsoProvider,
  SsoProviderKind,
} from "./sso-config.ts";
export { DEFAULT_PASSKEYS_CONFIG, passkeysConfigSchema } from "./passkeys-config.ts";
export type { FacilisPasskeysConfig, FacilisPasskeysConfigInput } from "./passkeys-config.ts";
export { DEFAULT_TOTP_CONFIG, totpConfigSchema } from "./totp-config.ts";
export type { FacilisTotpConfig, FacilisTotpConfigInput, TotpEnforcement } from "./totp-config.ts";
export {
  DEFAULT_EMAIL_VERIFICATION_CONFIG,
  facilisEmailVerificationConfigSchema,
} from "./verification-config.ts";
export type {
  FacilisEmailVerificationConfig,
  FacilisEmailVerificationConfigInput,
} from "./verification-config.ts";
export type { FacilisSecurityConfig } from "./security-config.ts";
export { DEFAULT_JOBS_CONFIG, facilisJobsConfigSchema } from "./jobs-config.ts";
export type { FacilisJobsConfig, FacilisJobsConfigInput } from "./jobs-config.ts";
export { DEFAULT_WORKFLOWS_CONFIG, facilisWorkflowsConfigSchema } from "./workflows-config.ts";
export type { FacilisWorkflowsConfig, FacilisWorkflowsConfigInput } from "./workflows-config.ts";
export { DEFAULT_PRERENDER_CONFIG, facilisPrerenderConfigSchema } from "./prerender-config.ts";
export type { FacilisPrerenderConfig, FacilisPrerenderConfigInput } from "./prerender-config.ts";
export { DEFAULT_STORAGE_CONFIG, STORAGE_DRIVERS } from "./storage-config.ts";
export type {
  FacilisStorageConfig,
  FacilisStorageConfigInput,
  FacilisStorageEncryptionConfig,
  StorageDriverKind,
} from "./storage-config.ts";
export { DEFAULT_CLIENT_CONFIG, facilisClientConfigSchema } from "./client-config.ts";
export type {
  ClientCapabilityDeclaration,
  ClientCapabilityDeclarationInput,
  FacilisClientConfig,
  FacilisClientConfigInput,
} from "./client-config.ts";
export {
  DEFAULT_EGRESS_CONFIG,
  DEFAULT_EGRESS_HEADERS,
  DEFAULT_EGRESS_METHODS,
  EGRESS_BRIDGE_PREFIX,
  EGRESS_METHODS,
  EGRESS_ORIGIN_ENV,
  facilisEgressConfigSchema,
  FORBIDDEN_EGRESS_HEADERS,
  parseEgressOrigin,
} from "./egress-config.ts";
export type {
  EgressMethod,
  FacilisEgressConfig,
  FacilisEgressConfigInput,
  FacilisEgressTarget,
  FacilisEgressTargetInput,
} from "./egress-config.ts";
