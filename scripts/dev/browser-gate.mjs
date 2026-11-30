/**
 * Host containment for the browser acceptance gates (issue #270).
 *
 * The IDE gates boot Chromium plus a WebContainer kernel, and each run spawns its own Vite
 * dev server (~1.3 GB RSS) and browser tree. On 2026-11-30 a shared 16-core host froze with
 * five orphaned Vite servers (ports 5203-5207) and four Chromium trees left behind by runs
 * that had been interrupted: swap was full and the desktop thrashed. Nothing was wrong with
 * the assertions; the gate had no lifecycle.
 *
 * This module gives every gate the same three guarantees the Postgres harness already has
 * (scripts/e2e-lock.mjs, scripts/e2e-process.mjs, docs/POSTGRES.md section 6):
 *
 *  - one run per host: an atomic slot lock, so parallel checkouts queue instead of piling up;
 *  - a run registry: each run records the process groups it spawned, and the next run reaps
 *    the groups of a run whose harness died before it could clean up;
 *  - supervision: the gate re-executes itself under scripts/e2e-watchdog.mjs, whose liveness
 *    pipe reaps the whole group even when the harness is SIGKILLed and no handler can run.
 *
 * Teardown itself (finally, signals, deadlines) stays in the gate and uses
 * scripts/e2e-process.mjs, which the gate and this module share.
 */
import { readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { acquireLock, isAlive } from "../e2e-lock.mjs";
import { killGroup, spawnGroup } from "../e2e-process.mjs";

const WATCHDOG = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "e2e-watchdog.mjs");

/** One slot per host: the tmpdir is per-machine, not per-checkout. */
export const DEFAULT_BROWSER_LOCK_FILE = path.join(os.tmpdir(), "facilis-browser-e2e.lock");
/** One registry entry per run, so a later run (or ide:smoke:reap) can find leftovers. */
export const DEFAULT_RUNS_DIR = path.join(os.tmpdir(), "facilis-browser-runs");

export function browserLockFile(env = process.env) {
  return env.FACILIS_BROWSER_LOCK || DEFAULT_BROWSER_LOCK_FILE;
}

export function browserLockWaitMs(env = process.env) {
  const raw = Number(env.FACILIS_BROWSER_LOCK_WAIT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

export function runsDir(env = process.env) {
  return env.FACILIS_BROWSER_RUNS_DIR || DEFAULT_RUNS_DIR;
}

export function acquireBrowserLock(options = {}) {
  return acquireLock({
    file: options.file ?? browserLockFile(),
    waitMs: options.waitMs ?? browserLockWaitMs(),
    label: "browser gate",
    hint:
      "The browser gates boot Chromium plus a WebContainer kernel and cost several GB of RAM; " +
      "parallel runs on a shared host saturated memory, filled swap and froze the desktop " +
      "(issue #270). They run one at a time per host.\n" +
      "Wait for that run, set FACILIS_BROWSER_LOCK_WAIT_MS=<ms> to queue for the slot, or " +
      "FACILIS_BROWSER_LOCK=<path> to deliberately use a separate slot.\n",
  });
}

/** Field 22 of /proc/<pid>/stat: the pid-reuse guard for a recorded process group. */
function startTicks(pid) {
  try {
    const stat = readFileSync("/proc/" + pid + "/stat", "utf8");
    return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19]);
  } catch {
    return null;
  }
}

function writeRecord(file, record) {
  writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
}

/**
 * Register this run and the process groups it owns. Call `track` for every spawnGroup child
 * (the watchdog that fronts a server or the browser, never a detached grandchild): the group
 * id is the watchdog's pid, and the recorded start time makes a recycled pid harmless.
 */
export function startRunRecord(options = {}) {
  const dir = options.dir ?? runsDir();
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, process.pid + ".json");
  const record = {
    pid: process.pid,
    startedAt: new Date().toISOString(),
    host: os.hostname(),
    cwd: process.cwd(),
    gate: options.gate ?? "browser-gate",
    artifacts: options.artifacts ?? null,
    groups: [],
  };
  writeRecord(file, record);
  return {
    file,
    record,
    track(child) {
      if (!child?.pid) return;
      record.groups.push({ pgid: child.pid, startTicks: startTicks(child.pid) });
      writeRecord(file, record);
    },
    close() {
      rmSync(file, { force: true });
    },
  };
}

/** Kill the process groups of runs whose harness pid is gone (and only those). */
export function reapStaleRuns(options = {}) {
  const dir = options.dir ?? runsDir();
  const log = options.log ?? ((message) => console.log(message));
  const killed = [];
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return killed;
  }
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const file = path.join(dir, entry);
    let record;
    try {
      record = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      rmSync(file, { force: true });
      continue;
    }
    if (isAlive(record?.pid)) continue;
    for (const group of record.groups ?? []) {
      if (!group?.pgid) continue;
      // A live leader whose identity changed is a recycled pid: never signal that group.
      const ticks = startTicks(group.pgid);
      if (ticks !== null && group.startTicks !== null && ticks !== group.startTicks) continue;
      if (killGroup(group.pgid, "SIGKILL")) killed.push(group.pgid);
    }
    rmSync(file, { force: true });
    log(
      "reaped stale " +
        (record.gate ?? "browser gate") +
        " run pid " +
        record.pid +
        (killed.length
          ? " (groups " + (record.groups ?? []).map((g) => g.pgid).join(", ") + ")"
          : ""),
    );
  }
  return killed;
}

/** Read-only view for `ide:smoke:status`: every registered run and whether it is alive. */
export function describeRuns(options = {}) {
  const dir = options.dir ?? runsDir();
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const runs = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    try {
      const record = JSON.parse(readFileSync(path.join(dir, entry), "utf8"));
      runs.push({ ...record, alive: isAlive(record.pid) });
    } catch {
      runs.push({ file: entry, alive: false, unreadable: true });
    }
  }
  return runs.toSorted((a, b) =>
    String(b.startedAt ?? "").localeCompare(String(a.startedAt ?? "")),
  );
}

/** Spawn a command under the watchdog, so its process group dies with this harness. */
export function spawnSupervised(command, args, options = {}) {
  return spawnGroup(process.execPath, [WATCHDOG, command, ...args], options);
}

/**
 * Re-execute this gate under the watchdog. The watchdog holds a pipe whose write end lives in
 * this process, so a SIGKILL of the CLI closes it and reaps the gate's process group; a plain
 * `finally` cannot run in that case. Returns null when already supervised.
 */
export function superviseSelf(options = {}) {
  if (process.env.FACILIS_SMOKE_SUPERVISED === "1") return null;
  const script = path.resolve(options.script ?? process.argv[1]);
  const args = options.args ?? process.argv.slice(2);
  const child = spawnGroup(process.execPath, [WATCHDOG, process.execPath, script, ...args], {
    cwd: options.cwd ?? process.cwd(),
    env: { ...process.env, FACILIS_SMOKE_SUPERVISED: "1" },
    stdio: ["pipe", "inherit", "inherit"],
  });
  console.log("supervisor: pid " + child.pid + " (liveness pipe held by this process)");
  return child;
}
