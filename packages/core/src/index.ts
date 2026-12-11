/**
 * `@facilis.dev/core` — the framework contract (SPEC §5.1).
 *
 * Named re-exports only: the public surface is a flat list so bundlers can tree-shake and
 * consumers never reach into internal modules.
 */

export {
  DB_MODES,
  DEFAULT_EGRESS_CONFIG,
  EGRESS_BRIDGE_PREFIX,
  EGRESS_METHODS,
  EGRESS_ORIGIN_ENV,
  FORBIDDEN_EGRESS_HEADERS,
  parseEgressOrigin,
  DEFAULT_EMAIL_VERIFICATION_CONFIG,
  DEFAULT_LOGGING_CONFIG,
  DEFAULT_PRERENDER_CONFIG,
  DEFAULT_SSO_CONFIG,
  DEFAULT_STORAGE_CONFIG,
  SSO_PROVIDER_KINDS,
  defineConfig,
  facilisConfigSchema,
  facilisEgressConfigSchema,
  facilisEmailVerificationConfigSchema,
  facilisPrerenderConfigSchema,
  ssoConfigSchema,
  ssoProviderSchema,
  STORAGE_DRIVERS,
} from "./config.ts";
export type {
  FacilisApiClientsConfig,
  FacilisApiClientsConfigInput,
  FacilisApiClientsRateLimitConfig,
} from "./api-clients-config.ts";
export type {
  DbMode,
  EgressMethod,
  FacilisEgressConfig,
  FacilisEgressConfigInput,
  FacilisEgressTarget,
  FacilisEgressTargetInput,
  FacilisAuthConfig,
  FacilisConfig,
  FacilisConfigInput,
  FacilisDbConfig,
  FacilisEmailVerificationConfig,
  FacilisEmailVerificationConfigInput,
  FacilisI18nConfig,
  FacilisNitroOptions,
  FacilisPrerenderConfig,
  FacilisPrerenderConfigInput,
  FacilisReleaseConfig,
  FacilisSecurityConfig,
  FacilisLoggingConfig,
  FacilisLoggingConfigInput,
  FacilisStorageConfig,
  FacilisStorageConfigInput,
  FacilisStorageEncryptionConfig,
  FacilisSsoConfig,
  FacilisSsoConfigInput,
  FacilisSsoProvider,
  SsoProviderKind,
  StorageDriverKind,
} from "./config.ts";
export * from "./passkeys-config.ts";
export * from "./totp-config.ts";
export {
  StorageUnavailableError,
  unavailableStorage,
  type StorageApi,
  type StorageDownloadOptions,
  type StoragePresignOptions,
  type StoragePutResult,
  type StorageStream,
  type StorageTokenPayload,
} from "./storage.ts";

export {
  LOG_KINDS,
  LOG_LEVELS,
  NOOP_LOGGER,
  NOOP_LOGGING_API,
  acceptRequestId,
  createAccessEntry,
  createErrorEntry,
  isLogLevel,
  logLevelEnabled,
  newLogRequestId,
  requestPath,
} from "./logging.ts";
export type {
  AccessLogEntry,
  AppLogEntry,
  AuditLogEntry,
  ErrorLogEntry,
  FacilisAuditInput,
  FacilisLogger,
  FacilisLoggingApi,
  FacilisLogRequestMeta,
  LogEntry,
  LogEntryMeta,
  LogKind,
  LogLevel,
} from "./logging.ts";

export { DEFAULT_JOBS_CONFIG, facilisJobsConfigSchema } from "./jobs-config.ts";
export type { FacilisJobsConfig, FacilisJobsConfigInput } from "./jobs-config.ts";
export { DEFAULT_WORKFLOWS_CONFIG, facilisWorkflowsConfigSchema } from "./workflows-config.ts";
export type { FacilisWorkflowsConfig, FacilisWorkflowsConfigInput } from "./workflows-config.ts";
export {
  defineJob,
  isJobDefinition,
  JOB_ERROR_CODES,
  JOB_STATUSES,
  JobError,
  serializeJobData,
} from "./jobs.ts";
export type {
  EnqueueJobOptions,
  JobDefinition,
  JobErrorCode,
  JobJson,
  JobListOptions,
  JobOverrides,
  JobQueueStats,
  JobRecord,
  JobRunContext,
  JobStatus,
  JobsApi,
} from "./jobs.ts";
export {
  serializeTaskData,
  TASK_DECISIONS,
  TASK_ERROR_CODES,
  TASK_KINDS,
  TASK_STATUSES,
  TaskError,
} from "./tasks.ts";
export type {
  RequestTaskInput,
  TaskActorContext,
  TaskDecision,
  TaskDecisionInput,
  TaskErrorCode,
  TaskJson,
  TaskKind,
  TaskListOptions,
  TaskRecord,
  TasksApi,
  TaskStatus,
} from "./tasks.ts";
export {
  defineWorkflow,
  isWorkflowDefinition,
  serializeWorkflowData,
  WORKFLOW_ERROR_CODES,
  WORKFLOW_STATUSES,
  WORKFLOW_STEP_KINDS,
  WorkflowError,
} from "./workflows.ts";
export type {
  WorkflowApprovalStep,
  WorkflowDefinition,
  WorkflowErrorCode,
  WorkflowJobStep,
  WorkflowJson,
  WorkflowListOptions,
  WorkflowProgressEntry,
  WorkflowRecord,
  WorkflowResolveContext,
  WorkflowsApi,
  WorkflowStatus,
  WorkflowStep,
  WorkflowStepIdentity,
  WorkflowStepKind,
} from "./workflows.ts";
export { createFixedWindowRateLimiter, MAX_WINDOWS } from "./rate-limit.ts";
export { parseRequestInput } from "./request-input.ts";
export type { FixedWindowRateLimiter, RateLimitDecision, RateLimitWindow } from "./rate-limit.ts";
export { createAuthorizedRoute, defineAuthorizedHandler } from "./route.ts";
export type {
  AuthContext,
  AuthorizedHandler,
  AuthorizedHandlerConfig,
  AuthorizedHandlerContext,
  RouteRuntimeOptions,
} from "./route.ts";
export type {
  AuditedElevationContext,
  SudoHandler,
  SudoOptions,
  SystemHandler,
  SystemOptions,
} from "./sudo.ts";

// The declared-surface contract (D-226) lives in its own barrel to keep this file small.
export * from "./index-surface.ts";

export type {
  FacilisContext,
  FacilisEventContext,
  FacilisHandlerContext,
  FacilisHandlerEvent,
  FacilisRequest,
  FacilisRequestEvent,
  FacilisResponse,
} from "./event.ts";

export {
  FACILIS_ERROR_CODES,
  FACILIS_ERROR_STATUS,
  fail,
  flattenZodIssues,
  invalidInput,
} from "./errors.ts";
export type { FacilisErrorBody, FacilisErrorCode } from "./errors.ts";

export {
  getDefaultLocale,
  registerCatalog,
  setDefaultLocale,
  setMissingTranslationHandler,
  t,
} from "./i18n.ts";
export type { I18nParams, MissingTranslationHandler } from "./i18n.ts";

export {
  buildManifest,
  isManifestSection,
  MANIFEST_SECTIONS,
  summarizeManifest,
} from "./manifest.ts";
export type {
  ApiHint,
  BlockCategory,
  BlockManifest,
  BuildManifestInput,
  ColumnSnapshot,
  FacilisManifest,
  FacilisMetaResponse,
  ForeignKeySnapshot,
  HttpMethod,
  LocaleCatalogs,
  ManifestFrameworkVersions,
  ManifestSection,
  ManifestSummary,
  ManifestWarning,
  PolicySnapshot,
  RouteMeta,
  SchemaSnapshot,
  TableSnapshot,
} from "./manifest.ts";

export { computeRevision } from "./revision.ts";
export * from "./runtime-config/index.ts";
export { DEFAULT_TENANT_ID } from "./tenancy.ts";
export type {
  BlockManifestRevisionSource,
  RevisionInput,
  SchemaFileRevisionSource,
} from "./revision.ts";

export { buildReleasePreview } from "./release-preview.ts";
export type { ReleasePreviewInput, ReleaseRouteFact, ReleaseSnapshot } from "./release-preview.ts";
export type {
  ApiDiff,
  ApiRouteChange,
  ApiRouteRef,
  BreakingChange,
  GitRef,
  PolicyChange,
  ReleasePolicySnapshot,
  ReleasePreview,
  ReleaseWarning,
  RiskClass,
  SchemaDiff,
  SchemaDiffSummary,
  SecurityDiff,
} from "./release.ts";
export {
  approvalMatches,
  parseReleaseArtifact,
  RELEASE_ARTIFACT_FORMAT_VERSION,
  releaseArtifactSchema,
  sealReleaseArtifact,
} from "./release-artifact.ts";
export type {
  ReleaseApproval,
  ReleaseArtifact,
  ReleaseArtifactInput,
  ReleaseArtifactIssue,
  ReleaseArtifactParseResult,
  ReleaseBatch,
  ReleaseProblem,
  ReleaseRef,
} from "./release-artifact.ts";

// The release generator, its SQL renderers and the dev consent file (D-158/D-193).
export * from "./schema-plan/public.ts";
