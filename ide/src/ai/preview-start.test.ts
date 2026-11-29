import { describe, expect, it } from "vitest";
import type { DevServerPhase, DevServerStatus } from "@/vv/dev-server-status";
import { createPreviewStart } from "./preview-start";

const ROOT = "/projects/app";

/** A dev server the test drives: a phase, an availability and a fake clock for the wait. */
function harness(options: { phase?: DevServerPhase; detail?: string | null } = {}) {
  let phase = options.phase ?? "never-started";
  let detail = options.detail ?? null;
  let available = false;
  let clock = 0;
  const starts: string[] = [];
  const ticks: (() => void)[] = [];
  const status = (): DevServerStatus => ({ phase, detail });
  const start = createPreviewStart(
    {
      available: () => available,
      root: () => ROOT,
      status,
      start: (root) => {
        starts.push(root);
      },
    },
    {
      timeoutMs: 1_000,
      pollMs: 100,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        for (const tick of ticks.splice(0, ticks.length)) tick();
      },
    },
  );
  return {
    start,
    starts,
    /** Run a callback after the next poll. */
    onTick(tick: () => void) {
      ticks.push(tick);
    },
    setPhase(next: DevServerPhase, cause: string | null = null) {
      phase = next;
      detail = cause;
    },
    setAvailable(next: boolean) {
      available = next;
    },
  };
}

describe("preview auto-start (#265)", () => {
  it("does nothing when the app is already running", async () => {
    const h = harness({ phase: "starting" });
    h.setAvailable(true);
    await expect(h.start.ensureRunning()).resolves.toBeNull();
    expect(h.starts).toEqual([]);
  });

  it("starts a server nobody ever started, then waits for the preview", async () => {
    const h = harness();
    h.onTick(() => {
      h.setPhase("starting");
      h.setAvailable(true);
    });
    await expect(h.start.ensureRunning()).resolves.toBeNull();
    expect(h.starts).toEqual([ROOT]);
  });

  it("shares one start between concurrent calls", async () => {
    const h = harness();
    h.onTick(() => {
      h.setPhase("starting");
      h.setAvailable(true);
    });
    const [first, second] = await Promise.all([h.start.ensureRunning(), h.start.ensureRunning()]);
    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(h.starts).toHaveLength(1);
  });

  it("waits instead of starting again when Run is already installing", async () => {
    const h = harness({ phase: "starting" });
    h.onTick(() => h.setAvailable(true));
    await expect(h.start.ensureRunning()).resolves.toBeNull();
    expect(h.starts).toEqual([]);
  });

  it("returns a failed run as data", async () => {
    const h = harness({
      phase: "failed",
      detail: "the last run died before the dev server bound a port",
    });
    await expect(h.start.ensureRunning()).resolves.toMatchObject({
      available: false,
      phase: "failed",
      reason: "the dev server did not start: the last run died before the dev server bound a port",
    });
    expect(h.starts).toEqual([]);
  });

  it("reports the budget when the app never answers", async () => {
    const h = harness();
    h.onTick(() => h.setPhase("starting"));
    await expect(h.start.ensureRunning()).resolves.toMatchObject({
      available: false,
      phase: "starting",
      reason:
        "the app is still starting: the dev server has not answered in 1 s; retry, a first install can take longer",
    });
    expect(h.starts).toEqual([ROOT]);
  });

  it("never restarts a server the user stopped", async () => {
    const h = harness({
      phase: "stopped",
      detail: "it served earlier in this tab and is not running now",
    });
    await expect(h.start.ensureRunning()).resolves.toMatchObject({
      available: false,
      phase: "stopped",
      reason:
        "the dev server is not running (it served earlier in this tab and is not running now): ask the user to Run it, then retry",
    });
    expect(h.starts).toEqual([]);
  });

  it("asks for Run once per tab when no server ever comes up", async () => {
    const h = harness();
    await h.start.ensureRunning();
    expect(h.starts).toHaveLength(1);
    const second = await h.start.ensureRunning();
    expect(second).toMatchObject({ available: false });
    expect(h.starts).toHaveLength(1);
  });

  it("refuses without a project", async () => {
    const start = createPreviewStart({
      available: () => false,
      root: () => null,
      status: () => ({ phase: "never-started", detail: null }),
      start: () => {
        throw new Error("must not start without a project");
      },
    });
    await expect(start.ensureRunning()).resolves.toMatchObject({
      available: false,
      reason: expect.stringContaining("no project folder"),
    });
  });
});
