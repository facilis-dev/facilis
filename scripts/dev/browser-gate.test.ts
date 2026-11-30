import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { afterEach, describe, expect, it } from "vitest";

import { spawnGroup, stopGroup, waitForExit } from "../e2e-process.mjs";
import { browserLockFile, describeRuns, reapStaleRuns, startRunRecord } from "./browser-gate.mjs";

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const task of cleanup.splice(0)) await task();
});

function tempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "browser-gate-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function deadPid() {
  const child = spawn(process.execPath, ["-e", "0"], { stdio: "ignore" });
  await waitForExit(child, 10_000);
  return child.pid;
}

function groupVictim() {
  const child = spawnGroup(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdio: "ignore",
  });
  cleanup.push(async () => {
    await stopGroup(child, 1_000);
  });
  return child;
}

describe("browserLockFile", () => {
  it("defaults to one slot per host and honours the override", () => {
    expect(browserLockFile({})).toBe(path.join(os.tmpdir(), "facilis-browser-e2e.lock"));
    expect(browserLockFile({ FACILIS_BROWSER_LOCK: "/tmp/custom.lock" })).toBe("/tmp/custom.lock");
  });
});

describe("run registry", () => {
  it("records this run and removes the record on close", () => {
    const dir = tempDir();
    const record = startRunRecord({ dir, gate: "test" });
    expect(existsSync(record.file)).toBe(true);
    expect(describeRuns({ dir })[0]).toMatchObject({ pid: process.pid, gate: "test", alive: true });
    record.close();
    expect(describeRuns({ dir })).toEqual([]);
  });

  it("reaps the groups of a run whose harness is gone", async () => {
    const dir = tempDir();
    const victim = groupVictim();
    const dead = await deadPid();
    writeFileSync(
      path.join(dir, dead + ".json"),
      JSON.stringify({
        pid: dead,
        gate: "stale",
        groups: [{ pgid: victim.pid, startTicks: null }],
      }),
    );
    const killed = reapStaleRuns({ dir, log: () => {} });
    expect(killed).toContain(victim.pid);
    expect(await waitForExit(victim, 5_000)).not.toBeNull();
    expect(describeRuns({ dir })).toEqual([]);
  });

  it("never signals the groups of a live run", async () => {
    const dir = tempDir();
    const victim = groupVictim();
    writeFileSync(
      path.join(dir, process.pid + ".json"),
      JSON.stringify({
        pid: process.pid,
        gate: "live",
        groups: [{ pgid: victim.pid, startTicks: null }],
      }),
    );
    expect(reapStaleRuns({ dir, log: () => {} })).toEqual([]);
    expect(victim.exitCode).toBeNull();
    expect(existsSync(path.join(dir, process.pid + ".json"))).toBe(true);
  });
});
