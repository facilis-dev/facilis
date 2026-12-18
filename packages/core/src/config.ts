import { z } from "zod";

import { authSchema, type FacilisAuthConfig, type FacilisAuthConfigInput } from "./auth-config.ts";
import {
  facilisJobsConfigSchema,
  type FacilisJobsConfig,
  type FacilisJobsConfigInput,
} from "./jobs-config.ts";
import {
  facilisWorkflowsConfigSchema,
  type FacilisWorkflowsConfig,
  type FacilisWorkflowsConfigInput,
} from "./workflows-config.ts";
import {
  facilisLoggingConfigSchema,
  type FacilisLoggingConfig,
  type FacilisLoggingConfigInput,
} from "./logging-config.ts";
import {
  facilisEgressConfigSchema,
  type FacilisEgressConfig,
  type FacilisEgressConfigInput,
} from "./egress-config.ts";
import {
  facilisClientConfigSchema,
  type FacilisClientConfig,
  type FacilisClientConfigInput,
} from "./client-config.ts";
import { securityConfigSchema, type FacilisSecurityConfig } from "./security-config.ts";
import { legacyConfigProblems } from "./config-legacy.ts";
import { crossCheckConfig } from "./config-validation.ts";
import { publicSectionSchema, runtimeSectionSchema } from "./runtime-config/schema.ts";
import type { FacilisPublicConfig, FacilisRuntimeDeclarations } from "./runtime-config/schema.ts";
import {
  facilisStorageConfigSchema,
  type FacilisStorageConfig,
  type FacilisStorageConfigInput,
} from "./storage-config.ts";
import {
  facilisPrerenderConfigSchema,
  type FacilisPrerenderConfig,
  type FacilisPrerenderConfigInput,
} from "./prerender-config.ts";

export * from "./config-sections.ts";

/**
 * The configuration contract of a Facilis project (SPEC §7.1).
 *
 * Everything here is declared in the project's `facilis.config.ts` and is therefore code:
 * reviewable, diffable and the only source of truth for roles and permissions (SPEC §8.4.1).
 */

/** Database driver modes supported by `@facilis.dev/db` (SPEC §7.1). */
export const DB_MODES = ["pglite", "postgres", "json"] as const;
export type DbMode = (typeof DB_MODES)[number];

export interface FacilisReleaseConfig {
  readonly ref: string;
}

export interface FacilisDbConfig {
  readonly tenantColumns: readonly string[];
  readonly ownerColumns: readonly string[];
}

export interface FacilisI18nConfig {
  readonly defaultLocale: string;
  readonly locales: readonly string[];
}

export type {
  FacilisAuthConfig,
  FacilisAuthConfigInput,
  FacilisServiceAccountsConfig,
  FacilisServiceAccountsConfigInput,
} from "./auth-config.ts";

/**
 * Nitro options owned by the project (D-034).
 *
 * Facilis validates only the shape — an object — and passes every key to Nitro untouched:
 * these are Nitro's options, not the framework's. `@facilis.dev/nitro` merges them over the
 * Facilis defaults (`serverDir: "./server"`, `experimental.openAPI: true`), so a project
 * only declares what it changes.
 */
export type FacilisNitroOptions = Readonly<Record<string, unknown>>;

export interface FacilisConfig {
  readonly release: FacilisReleaseConfig;
  readonly db: FacilisDbConfig;
  readonly i18n: FacilisI18nConfig;
  readonly auth: FacilisAuthConfig;
  /** Background-job queue settings (D-107, docs/JOBS.md §4). */
  readonly jobs: FacilisJobsConfig;
  /** Workflow runner settings (D-135, docs/WORKFLOWS.md §10). */
  readonly workflows: FacilisWorkflowsConfig;
  /** Binary uploads (D-053): the framework limits; the target is runtime config (D-224). */
  readonly storage: FacilisStorageConfig;
  /** Request-origin policy; always present so the wrapper never guesses (SPEC §8). */
  readonly security: FacilisSecurityConfig;
  /** Operator logging defaults (D-119): what is collected; level and sinks are runtime-owned. */
  readonly logging: FacilisLoggingConfig;
  /** Dev-only outbound bridge targets (D-229); `{ enabled: false, targets: [] }` means off. */
  readonly egress: FacilisEgressConfig;
  /** Declared client capability policy (D-20261206); `{ capabilities: [] }` means none. */
  readonly client: FacilisClientConfig;
  readonly nitro: FacilisNitroOptions;
  /** Route-level prerendering allowlist (D-202); `{ routes: [] }` means off. */
  readonly prerender: FacilisPrerenderConfig;
  /** Server surface overridable at boot (D-224): every key the app reads is declared here. */
  readonly runtime: FacilisRuntimeDeclarations;
  /** Values baked into the client bundle at build time (D-224); never a secret. */
  readonly public: FacilisPublicConfig;
}

/**
 * Authored form of the config: everything has a default except the auth declaration, and
 * arrays are readonly so a fully-typed `FacilisConfig` can be passed back in unchanged.
 */
export interface FacilisConfigInput {
  readonly release?: { readonly ref?: string };
  readonly db?: {
    readonly tenantColumns?: readonly string[];
    readonly ownerColumns?: readonly string[];
  };
  readonly i18n?: { readonly defaultLocale?: string; readonly locales?: readonly string[] };
  /** Passed to Nitro unchanged; `@facilis.dev/nitro` merges the framework defaults underneath. */
  readonly nitro?: FacilisNitroOptions;
  readonly auth: FacilisAuthConfigInput;
  /** Background-job queue settings; every key has a default (D-107). */
  readonly jobs?: FacilisJobsConfigInput;
  /** Workflow runner settings (D-135); every key has a default. */
  readonly workflows?: FacilisWorkflowsConfigInput;
  /** Binary upload limits (D-053, D-117); every key has a default. */
  readonly storage?: FacilisStorageConfigInput;
  /** Logging defaults (D-119); the level lives in `runtime` (D-224). */
  readonly logging?: FacilisLoggingConfigInput;
  /** Dev-only outbound bridge targets (D-229); every key has a default. */
  readonly egress?: FacilisEgressConfigInput;
  /** Declared client capability policy (D-20261206); defaults to no capabilities. */
  readonly client?: FacilisClientConfigInput;
  /** Request-origin allow-list; defaults to same-origin only. */
  readonly security?: {
    readonly trustedOrigins?: readonly string[];
  };
  /** Route-level prerendering (D-202); every key has a default. */
  readonly prerender?: FacilisPrerenderConfigInput;
  /** Server surface overridable at boot (D-224); keys the app reads are keys it declares. */
  readonly runtime?: FacilisRuntimeDeclarations;
  /** Client surface baked at build time (D-224); no secret marker is accepted here. */
  readonly public?: FacilisPublicConfig;
}

const DEFAULT_RELEASE_REF = "main";
const DEFAULT_TENANT_COLUMN = "tenantId";
const DEFAULT_OWNER_COLUMN = "ownerId";
const DEFAULT_LOCALE = "en";

const DEFAULT_DB_CONFIG = {
  tenantColumns: [DEFAULT_TENANT_COLUMN],
  ownerColumns: [DEFAULT_OWNER_COLUMN],
};

const DEFAULT_I18N_CONFIG = { defaultLocale: DEFAULT_LOCALE, locales: [DEFAULT_LOCALE] };

const releaseSchema = z
  .strictObject({
    ref: z.string().min(1, "release.ref must be a non-empty git ref"),
  })
  // A generated project boots against its own branch; `main` is the least surprising default.
  .default({ ref: DEFAULT_RELEASE_REF });

const dbSchema = z
  .strictObject({
    tenantColumns: z.array(z.string().min(1)).default([DEFAULT_TENANT_COLUMN]),
    ownerColumns: z.array(z.string().min(1)).default([DEFAULT_OWNER_COLUMN]),
  })
  .default(() => DEFAULT_DB_CONFIG);

const i18nSchema = z
  .strictObject({
    defaultLocale: z.string().min(1).default(DEFAULT_LOCALE),
    locales: z.array(z.string().min(1)).default([DEFAULT_LOCALE]),
  })
  .default(() => DEFAULT_I18N_CONFIG);

// Nitro's own options are not Facilis's contract, so the section is a pass-through: keep
// the object as authored and let @facilis.dev/nitro apply the framework defaults underneath.
const nitroSchema = z.record(z.string(), z.unknown()).default({});

const baseConfigSchema = z.strictObject({
  release: releaseSchema,
  db: dbSchema,
  i18n: i18nSchema,
  auth: authSchema,
  jobs: facilisJobsConfigSchema,
  workflows: facilisWorkflowsConfigSchema,
  storage: facilisStorageConfigSchema,
  security: securityConfigSchema,
  logging: facilisLoggingConfigSchema,
  egress: facilisEgressConfigSchema,
  client: facilisClientConfigSchema,
  nitro: nitroSchema,
  prerender: facilisPrerenderConfigSchema,
  runtime: runtimeSectionSchema,
  public: publicSectionSchema,
});

/**
 * Zod schema for the complete `FacilisConfig` shape.
 *
 * Sections other than `auth` have documented defaults so a generated project can grow into
 * them; the auth block is always explicit and cross-checked (SPEC §8.4.1).
 */
export const facilisConfigSchema = baseConfigSchema.superRefine(crossCheckConfig);

/**
 * Validates `facilis.config.ts` and returns the resolved, full config.
 *
 * Throws a readable error instead of returning a partially valid contract: a project with
 * unknown role permissions must fail at boot (SPEC §8.4.1), not on the first request.
 */
export function defineConfig(config: FacilisConfigInput): FacilisConfig {
  // The removed keys get the replacement in the message: the move is breaking on purpose (D-224).
  const legacy = legacyConfigProblems(config);
  if (legacy.length > 0) {
    throw new Error("Invalid facilis config:\n" + legacy.join("\n"));
  }
  const result = facilisConfigSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid facilis config:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
