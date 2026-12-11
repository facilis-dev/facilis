import type { FacilisJobsConfig } from "@facilis.dev/core";

import type { JobStore, JobTimers, PruneOptions } from "./contracts.ts";
import { SYSTEM_TIMERS } from "./engine-support.ts";

/**
 * Retention scheduling (D-20261211, docs/JOBS.md §10): one prune at start, then one per
 * `retentionSweepMs`. Kept out of engine.ts so the scheduler stays under the 300-line gate and
 * the sweep is testable without a queue.
 */

/** The retention slice of the jobs config; the rest of the section is unrelated here. */
export type RetentionConfig = Pick<
  FacilisJobsConfig,
  "retentionDays" | "retentionMaxRows" | "retentionSweepMs"
>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Context of a failed sweep; boot turns it into the existing jobs_runtime_error warning. */
export const RETENTION_ERROR_CONTEXT = "retention.prune";

export interface RetentionSweeper {
  /** Sweeps once, then arms the interval until `stop`. A disabled window schedules nothing. */
  start(): Promise<void>;
  stop(): void;
}

export interface RetentionOptions {
  readonly store: JobStore;
  readonly config: RetentionConfig;
  /** Receives a failed sweep; retention is housekeeping and must never break the queue. */
  readonly onError: (error: unknown, context: string) => void;
  /** Defaults to the process clock and timers; tests inject a deterministic version. */
  readonly timers?: JobTimers;
}

export function createRetentionSweeper(options: RetentionOptions): RetentionSweeper {
  const { store, config, onError } = options;
  const timers = options.timers ?? SYSTEM_TIMERS;
  let timer: unknown = null;
  let sweeping = false;
  let stopped = false;

  /** The window of one sweep; null when both dimensions are 0, i.e. nothing to prune. */
  function window(nowMs: number): PruneOptions | null {
    const finishedBefore =
      config.retentionDays > 0 ? new Date(nowMs - config.retentionDays * DAY_MS) : undefined;
    const keepRows = config.retentionMaxRows > 0 ? config.retentionMaxRows : undefined;
    if (finishedBefore === undefined && keepRows === undefined) return null;
    return { finishedBefore, keepRows };
  }

  async function sweep(): Promise<void> {
    timer = null;
    if (stopped) return;
    const prune = window(timers.now());
    if (prune !== null) {
      try {
        await store.prune(prune);
      } catch (error) {
        // A failing prune is a warning, not a crash: the queue itself is still healthy.
        onError(error, RETENTION_ERROR_CONTEXT);
      }
    }
    // Re-armed after the sweep settles, so a slow prune cannot stack overlapping sweeps.
    if (!stopped) timer = timers.setTimeout(() => void sweep(), config.retentionSweepMs);
  }

  return {
    async start(): Promise<void> {
      if (stopped || sweeping || timer !== null) return;
      // Both dimensions at 0 disables retention entirely: no first sweep and no interval.
      if (window(timers.now()) === null) return;
      sweeping = true;
      try {
        await sweep();
      } finally {
        sweeping = false;
      }
    },
    stop(): void {
      stopped = true;
      if (timer !== null) {
        timers.clearTimeout(timer);
        timer = null;
      }
    },
  };
}
