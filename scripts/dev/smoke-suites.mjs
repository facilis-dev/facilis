/**
 * Suite selection and per-suite budgets for the browser gates (issue #270).
 *
 * The IDE gate used to be one unbounded sequence: a wedged page in the chat checks left the
 * whole run hanging with no report and no cleanup. Each named suite now has its own budget,
 * and `--only`/`--skip` run a subset. Order stays canonical because the suites share one
 * booted project; the dependency map makes a subset honest (panels need the write checks to
 * have produced routes, schema and git history).
 */
import { withTimeout } from "../e2e-process.mjs";

/** Canonical order: the same sequence the monolithic gate had. */
export const SUITE_ORDER = [
  "facilis",
  "localPackages",
  "intellisense",
  "write",
  "devState",
  "chat",
  "panels",
  "keyboard",
  "tour",
  "delete",
  "mobile",
];

/** A selected suite pulls in what it asserts about. */
export const SUITE_DEPENDENCIES = {
  write: ["facilis"],
  devState: ["write"],
  panels: ["write"],
};

export const DEFAULT_SUITE_BUDGETS = {
  facilis: 180_000,
  localPackages: 120_000,
  intellisense: 90_000,
  write: 240_000,
  devState: 30_000,
  chat: 180_000,
  // Measured at 132 s on the reference host after the Playwright move (121 checks); 120 s
  // cut the suite off mid-run and reported a timeout that looked like a product failure.
  panels: 180_000,
  keyboard: 90_000,
  tour: 60_000,
  delete: 90_000,
  mobile: 120_000,
};

export function parseSuiteList(value) {
  if (!value) return [];
  return String(value)
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

/**
 * Expand `only` through the dependency map, then remove `skip`. Unknown names and a skip
 * that removes a dependency of a selected suite are usage errors, not silent no-ops.
 */
export function resolveSuites(options = {}) {
  const all = options.all ?? SUITE_ORDER;
  const deps = options.deps ?? SUITE_DEPENDENCIES;
  const only = options.only ?? [];
  const skip = options.skip ?? [];
  const known = new Set(all);
  for (const name of [...only, ...skip]) {
    if (!known.has(name)) {
      throw new Error(`unknown smoke suite "${name}" (expected one of: ${all.join(", ")})`);
    }
  }
  const chosen = new Set();
  const add = (name) => {
    if (chosen.has(name)) return;
    chosen.add(name);
    for (const dependency of deps[name] ?? []) add(dependency);
  };
  if (only.length > 0) for (const name of only) add(name);
  else for (const name of all) chosen.add(name);
  for (const name of skip) chosen.delete(name);
  for (const name of chosen) {
    for (const dependency of deps[name] ?? []) {
      if (!chosen.has(dependency)) {
        throw new Error(`smoke suite "${name}" requires "${dependency}", which --skip removed`);
      }
    }
  }
  return all.filter((name) => chosen.has(name));
}

export function suiteBudget(name, env = process.env) {
  const override = Number(env["SMOKE_SUITE_" + name.toUpperCase() + "_TIMEOUT_MS"]);
  if (Number.isFinite(override) && override > 0) return override;
  return DEFAULT_SUITE_BUDGETS[name] ?? 120_000;
}

/**
 * Run one suite under its budget. A timeout is reported as `timedOut` so the caller can stop
 * the run (a wedged page makes every later suite meaningless) while still writing a report.
 */
export async function runSuite(name, budgetMs, fn, options = {}) {
  const log = options.log ?? ((message) => console.log(message));
  const started = Date.now();
  try {
    const value = await withTimeout(Promise.resolve().then(fn), budgetMs, `suite "${name}"`);
    const ms = Date.now() - started;
    log(`suite ${name}: ok (${ms} ms)`);
    return { name, ok: true, ms, value };
  } catch (error) {
    const ms = Date.now() - started;
    const timedOut = /timed out after/.test(String(error?.message));
    log(
      `suite ${name}: ${timedOut ? "TIMED OUT" : "FAILED"} after ${ms} ms :: ` +
        (error?.message ?? error),
    );
    return { name, ok: false, ms, timedOut, error };
  }
}
