#!/usr/bin/env node
/**
 * Host hygiene for the browser gates (issue #270): what is holding the slot, what runs are
 * registered, and a manual reaper for the groups a killed run left behind.
 *
 *   pnpm ide:smoke:status
 *   pnpm ide:smoke:reap
 */
import { isAlive, readHolder } from "../e2e-lock.mjs";
import { browserLockFile, describeRuns, reapStaleRuns, runsDir } from "./browser-gate.mjs";

const command = process.argv[2];

function status() {
  const lockFile = browserLockFile();
  const holder = readHolder(lockFile);
  console.log("host lock: " + lockFile);
  if (!holder) console.log("  free");
  else {
    console.log(
      "  " +
        (isAlive(holder.pid) ? "held" : "STALE") +
        " by pid " +
        holder.pid +
        ", started " +
        holder.startedAt +
        ", cwd " +
        (holder.cwd ?? "?"),
    );
  }
  const runs = describeRuns();
  console.log("runs: " + runsDir());
  if (runs.length === 0) {
    console.log("  none");
    return;
  }
  for (const run of runs) {
    const groups = (run.groups ?? []).map((group) => group.pgid).join(",");
    console.log(
      "  " +
        (run.alive ? "RUNNING" : "stale  ") +
        " pid " +
        (run.pid ?? "?") +
        " " +
        (run.gate ?? "?") +
        " " +
        (run.startedAt ?? "?") +
        (groups ? " groups=" + groups : "") +
        " cwd " +
        (run.cwd ?? "?"),
    );
  }
}

function reap() {
  const killed = reapStaleRuns();
  console.log(killed.length > 0 ? "reaped groups: " + killed.join(", ") : "nothing to reap");
}

if (command === "status") status();
else if (command === "reap") reap();
else {
  console.error("usage: node scripts/dev/smoke-control.mjs <status|reap>");
  process.exit(2);
}
