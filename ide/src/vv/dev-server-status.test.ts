import { describe, expect, it } from "vitest";
import { devServerStatus, type DevServerFacts } from "./dev-server-status";

const ROOT = "/projects/app";

function facts(overrides: Partial<DevServerFacts> = {}): DevServerFacts {
  return { previewTabs: [], runPhase: null, runFailed: false, parkedRun: null, ...overrides };
}

describe("dev server status (#265)", () => {
  it("is never-started in a tab that never ran the app", () => {
    expect(devServerStatus(ROOT, facts())).toEqual({ phase: "never-started", detail: null });
  });

  it("is starting while Run narrates this project", () => {
    const status = devServerStatus(ROOT, facts({ runPhase: { rootPath: ROOT } }));
    expect(status.phase).toBe("starting");
    // Another folder's run does not start this one.
    expect(devServerStatus(ROOT, facts({ runPhase: { rootPath: "/other" } })).phase).toBe(
      "never-started",
    );
  });

  it("is stopped when the tab mirrored a dev server earlier", () => {
    expect(devServerStatus(ROOT, facts({ previewTabs: [{ port: null }, { port: 3000 }] }))).toEqual(
      {
        phase: "stopped",
        detail: "it served earlier in this tab and is not running now",
      },
    );
  });

  it("is failed when the last run died before it bound a port", () => {
    expect(devServerStatus(ROOT, facts({ runFailed: true }))).toEqual({
      phase: "failed",
      detail: "the last run died before the dev server bound a port",
    });
  });

  it("reports the prompt a Run is parked on", () => {
    expect(devServerStatus(ROOT, facts({ parkedRun: "framework-gate" })).detail).toContain(
      "framework packages",
    );
    expect(devServerStatus(ROOT, facts({ parkedRun: "consent" })).detail).toContain(
      "this device asks",
    );
  });
});
