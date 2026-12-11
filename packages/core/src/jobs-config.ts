import { z } from "zod";

/**
 * The `jobs` section of `facilis.config.ts` (D-107, docs/JOBS.md §4).
 *
 * Defaults are deliberately conservative: no retry (at-least-once makes retries a business
 * decision), two slots and a 30 s attempt bound. A definition may override maxAttempts and
 * timeoutMs; the rest is queue-wide.
 */
export interface FacilisJobsConfig {
  /** Maximum attempts executing at the same time. */
  readonly maxConcurrent: number;
  /** Total attempts per job including the first; 1 means "no retry". */
  readonly maxAttempts: number;
  /** Base delay of the exponential backoff before a retry. */
  readonly retryDelayMs: number;
  /** Ceiling the backoff doubles up to, so a long-lived retry cannot defer for days. */
  readonly retryMaxDelayMs: number;
  /** Wall-clock bound of one attempt. */
  readonly timeoutMs: number;
  /** Scheduler tick interval. */
  readonly pollIntervalMs: number;
  /** Persist the queue in `facilis_jobs`; false keeps it in memory only. */
  readonly persist: boolean;
  /** Delete finished rows older than this; 0 disables the age dimension. */
  readonly retentionDays: number;
  /** Keep only the newest N finished rows per table; 0 disables the count dimension. */
  readonly retentionMaxRows: number;
  /** Interval of the retention sweep; both retention dimensions at 0 disable it. */
  readonly retentionSweepMs: number;
}

/** The default `jobs` section; also what a config that omits it resolves to. */
export const DEFAULT_JOBS_CONFIG: FacilisJobsConfig = {
  maxConcurrent: 2,
  maxAttempts: 1,
  retryDelayMs: 5000,
  retryMaxDelayMs: 300_000,
  timeoutMs: 30_000,
  pollIntervalMs: 1000,
  persist: true,
  retentionDays: 30,
  retentionMaxRows: 1000,
  retentionSweepMs: 3_600_000,
};

const positiveInteger = z.number().int().positive();

/** Zod schema for the authored `jobs` section; `strictObject` rejects unknown keys. */
export const facilisJobsConfigSchema = z
  .strictObject({
    maxConcurrent: positiveInteger.default(DEFAULT_JOBS_CONFIG.maxConcurrent),
    maxAttempts: positiveInteger.default(DEFAULT_JOBS_CONFIG.maxAttempts),
    retryDelayMs: z.number().int().min(0).default(DEFAULT_JOBS_CONFIG.retryDelayMs),
    // A cap below the base would make the first retry shorter than the configured base.
    retryMaxDelayMs: positiveInteger.default(DEFAULT_JOBS_CONFIG.retryMaxDelayMs),
    timeoutMs: positiveInteger.default(DEFAULT_JOBS_CONFIG.timeoutMs),
    // A tick under 100 ms would busy-loop a browser worker for no benefit.
    pollIntervalMs: z.number().int().min(100).default(DEFAULT_JOBS_CONFIG.pollIntervalMs),
    persist: z.boolean().default(DEFAULT_JOBS_CONFIG.persist),
    // 0 is the "off switch" of each retention dimension, so neither can be negative.
    retentionDays: z.number().int().min(0).default(DEFAULT_JOBS_CONFIG.retentionDays),
    retentionMaxRows: z.number().int().min(0).default(DEFAULT_JOBS_CONFIG.retentionMaxRows),
    // A sub-second sweep would query three tables in a loop for no benefit.
    retentionSweepMs: z.number().int().min(1000).default(DEFAULT_JOBS_CONFIG.retentionSweepMs),
  })
  .default(() => DEFAULT_JOBS_CONFIG);

/** Authored form of the section (every key optional). */
export type FacilisJobsConfigInput = z.input<typeof facilisJobsConfigSchema>;
