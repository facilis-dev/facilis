import { afterEach, describe, expect, it, vi } from "vitest";

import type { PruneOptions } from "./contracts.ts";
import { createMemoryJobStore } from "./memory-store.ts";
import { createRetentionSweeper, RETENTION_ERROR_CONTEXT } from "./retention.ts";

const SWEEP_MS = 60_000;
const CONFIG = { retentionDays: 30, retentionMaxRows: 1000, retentionSweepMs: SWEEP_MS };
const START = new Date("2026-11-07T12:00:00.000Z");

function fixture(overrides: Partial<typeof CONFIG> = {}, fail = false) {
  const store = createMemoryJobStore();
  const calls: PruneOptions[] = [];
  const errors: string[] = [];
  // The memory store is the JobStore under test; only prune is observed here.
  store.prune = async (options) => {
    calls.push(options);
    if (fail) throw new Error("prune failed");
    return 0;
  };
  const sweeper = createRetentionSweeper({
    store,
    config: { ...CONFIG, ...overrides },
    onError: (_error, context) => errors.push(context),
  });
  return { sweeper, calls, errors };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createRetentionSweeper", () => {
  it("sweeps on start, again after the interval, and not after stop", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    const { sweeper, calls, errors } = fixture();

    await sweeper.start();
    expect(calls).toHaveLength(1);
    // The window is the configured age (30 days back) plus the configured row cap.
    expect(calls[0]?.finishedBefore?.toISOString()).toBe("2026-10-08T12:00:00.000Z");
    expect(calls[0]?.keepRows).toBe(1000);

    await vi.advanceTimersByTimeAsync(SWEEP_MS);
    expect(calls).toHaveLength(2);

    sweeper.stop();
    await vi.advanceTimersByTimeAsync(10 * SWEEP_MS);
    expect(calls).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it("disables the sweep entirely when both dimensions are 0", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    const { sweeper, calls } = fixture({ retentionDays: 0, retentionMaxRows: 0 });

    await sweeper.start();
    await vi.advanceTimersByTimeAsync(10 * SWEEP_MS);
    // Not even the start-up sweep runs: nothing could be deleted.
    expect(calls).toEqual([]);
    sweeper.stop();
  });

  it("passes only the dimension that is enabled", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    const { sweeper, calls } = fixture({ retentionDays: 0 });

    await sweeper.start();
    expect(calls[0]).toEqual({ finishedBefore: undefined, keepRows: 1000 });
    sweeper.stop();
  });

  it("reports a failing prune and keeps sweeping instead of throwing", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    const { sweeper, calls, errors } = fixture({}, true);

    await expect(sweeper.start()).resolves.toBeUndefined();
    expect(errors).toEqual([RETENTION_ERROR_CONTEXT]);
    // The interval is re-armed even after a failure: housekeeping must not stop itself.
    await vi.advanceTimersByTimeAsync(SWEEP_MS);
    expect(calls).toHaveLength(2);
    sweeper.stop();
  });
});
