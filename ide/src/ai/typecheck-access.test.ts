// The typecheck seam over a fake kernel bridge (D-230): the fixed command, the diagnostic
// result, the timeout kill and the abort kill — and that a failure is data, not a crash.

import { afterEach, describe, expect, it, vi } from "vitest";

import type { KernelMessage } from "@/vv/kernel";

import { isPtcToolError } from "./ptc/protocol";
import {
  createTypecheckAccess,
  TYPECHECK_TIMEOUT_MS,
  type TypecheckBridge,
} from "./typecheck-access";

const ROOT = "/home/user/projects/app";

function fakeBridge(files: readonly string[] = [ROOT + "/tsconfig.json"]) {
  const handlers = new Map<string, Set<(m: KernelMessage) => void>>();
  const posts: Array<{ type: string; extra: Record<string, unknown> }> = [];
  const emit = (type: string, extra: Record<string, unknown>): void => {
    for (const handler of handlers.get(type) ?? []) handler({ type, ...extra });
  };
  const bridge: TypecheckBridge = {
    post: (type, extra = {}) => {
      posts.push({ type, extra });
    },
    request: async (type, extra = {}) => {
      if (type === "vv-stat") {
        const path = String(extra.path ?? "");
        return { type: "vv-reply", ok: true, exists: files.includes(path), isDir: false };
      }
      return { type: "vv-reply", ok: false };
    },
    on: (type, handler) => {
      const set = handlers.get(type) ?? new Set();
      handlers.set(type, set);
      set.add(handler);
      return () => {
        set.delete(handler);
      };
    },
  };
  const spawn = () => posts.find((entry) => entry.type === "proc-spawn");
  const execId = () => String(spawn()?.extra.execId ?? "");
  const killed = () => posts.filter((entry) => entry.type === "proc-kill").length;
  return { bridge, posts, emit, spawn, execId, killed };
}

function access(k: ReturnType<typeof fakeBridge>, root: string | null = ROOT) {
  return createTypecheckAccess({ bridge: k.bridge, root: () => root });
}

/** The access probes the VFS before spawning, so let the microtasks settle first. */
async function spawned(k: ReturnType<typeof fakeBridge>) {
  await vi.waitFor(() => expect(k.spawn()).toBeDefined());
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createTypecheckAccess", () => {
  it("reports a missing project and a missing tsconfig as data without spawning", async () => {
    const noProject = fakeBridge();
    const missing = (await access(noProject, null).run()) as { available: boolean; reason: string };
    expect(missing.available).toBe(false);
    expect(missing.reason).toContain("no project");
    const noConfig = fakeBridge([]);
    const result = (await access(noConfig).run()) as { available: boolean; reason: string };
    expect(result.available).toBe(false);
    expect(result.reason).toContain("tsconfig.json");
    expect(noConfig.spawn()).toBeUndefined();
  });

  it("runs the fixed compiler command in the project root and reports a clean project", async () => {
    const k = fakeBridge();
    const pending = access(k).run();
    await spawned(k);
    expect(k.spawn()?.extra).toMatchObject({
      command: "tsc",
      args: ["--noEmit", "-p", "tsconfig.json"],
      cwd: ROOT,
    });
    k.emit("proc-out", { execId: k.execId(), chunk: "" });
    k.emit("proc-exit", { execId: k.execId(), code: 0 });
    expect(await pending).toEqual({
      ok: true,
      errors: [],
      truncated: false,
      durationMs: expect.any(Number),
    });
  });

  it("returns the diagnostics with project-relative paths when the compiler fails", async () => {
    const k = fakeBridge();
    const pending = access(k).run();
    await spawned(k);
    k.emit("proc-out", {
      execId: k.execId(),
      chunk:
        `${ROOT}/src/app.ts(3,10): error TS2304: Cannot find name 'foo'.\n` +
        "src/app.ts(4,1): error TS1005: ';' expected.\n",
    });
    k.emit("proc-exit", { execId: k.execId(), code: 2 });
    expect(await pending).toMatchObject({
      ok: false,
      truncated: false,
      errors: [
        { file: "src/app.ts", line: 3, column: 10, code: "TS2304" },
        { file: "src/app.ts", line: 4, column: 1, code: "TS1005" },
      ],
    });
  });

  it("reports a non-zero exit without diagnostics as the redacted output", async () => {
    const k = fakeBridge();
    const pending = access(k).run();
    await spawned(k);
    k.emit("proc-out", { execId: k.execId(), chunk: 'Internal error: apiToken = "abc123"\n' });
    k.emit("proc-exit", { execId: k.execId(), code: 1 });
    const result = (await pending) as { available: boolean; reason: string };
    expect(result.available).toBe(false);
    expect(result.reason).toContain("Internal error");
    expect(result.reason).not.toContain("abc123");
  });

  it("kills the compiler and reports the budget when it does not finish", async () => {
    vi.useFakeTimers();
    const k = fakeBridge();
    const pending = access(k).run();
    await vi.advanceTimersByTimeAsync(0);
    expect(k.spawn()).toBeDefined();
    await vi.advanceTimersByTimeAsync(TYPECHECK_TIMEOUT_MS);
    const result = (await pending) as { available: boolean; reason: string };
    expect(result.available).toBe(false);
    expect(result.reason).toContain("did not finish");
    expect(k.killed()).toBe(1);
  });

  it("kills the compiler and fails with an abort when the program is stopped", async () => {
    const k = fakeBridge();
    const controller = new AbortController();
    const pending = access(k).run({ signal: controller.signal });
    await spawned(k);
    k.emit("proc-out", { execId: k.execId(), chunk: "checking..." });
    controller.abort();
    await expect(pending).rejects.toSatisfy(isPtcToolError);
    expect(k.killed()).toBe(1);
  });
});
