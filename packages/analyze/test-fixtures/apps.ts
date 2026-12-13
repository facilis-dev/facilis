/**
 * The shipped apps the analyzer gates run over (issue #352).
 *
 * The gates used to discover apps by walking `examples/*` and filtering on a surface directory,
 * so renaming `examples/todo-app` — or deleting its `server/routes/` — silently removed the app
 * from the gate: the suite stayed green while the D-157 checks stopped looking at it. The
 * registry below is the expectation the workspace is compared against in both directions, and
 * every lookup fails loudly naming the path it expected.
 *
 * Surface paths come from the layout contract (`src/layout.ts`), so a surface moved there changes
 * here too.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { PROJECT_LAYOUT } from "../src/layout.ts";

/** A layout surface a shipped app is expected to ship. */
export type AppSurface = "config" | "locales" | "routes" | "schema" | "jobs" | "workflows";

export interface ShippedApp {
  readonly name: string;
  readonly surfaces: readonly AppSurface[];
}

/**
 * One row per directory under `examples/`. Adding, renaming or removing an app fails the gates
 * until this table says what the app ships — that is the point: no app leaves the gate silently.
 */
export const SHIPPED_APPS: readonly ShippedApp[] = [
  { name: "docs-app", surfaces: ["locales"] },
  { name: "showcase-app", surfaces: ["locales"] },
  { name: "starter-app", surfaces: ["config", "locales", "routes", "schema"] },
  {
    name: "todo-app",
    surfaces: ["config", "locales", "routes", "schema", "jobs", "workflows"],
  },
];

/** The project-relative paths that satisfy a surface; any one of them is enough. */
function surfacePaths(surface: AppSurface): readonly string[] {
  switch (surface) {
    case "config":
      return [PROJECT_LAYOUT.config.file];
    case "locales":
      return [PROJECT_LAYOUT.locales.dir];
    case "routes":
      return PROJECT_LAYOUT.routes.dirs;
    case "schema":
      return PROJECT_LAYOUT.schema.entries;
    case "jobs":
      return [PROJECT_LAYOUT.jobs.dir];
    case "workflows":
      return [PROJECT_LAYOUT.workflows.dir];
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * The registered apps, after checking that the workspace and the table agree. An unregistered
 * directory would be skipped by every gate; a registered app that vanished means a rename landed
 * without updating the table.
 */
export function shippedApps(repoRoot: string): readonly ShippedApp[] {
  const examples = join(repoRoot, "examples");
  const found = readdirSync(examples, { withFileTypes: true })
    .filter((entry) => isDirectory(join(examples, entry.name)))
    .map((entry) => entry.name)
    .toSorted();
  const registered = SHIPPED_APPS.map((app) => app.name).toSorted();
  const unknown = found.filter((name) => !registered.includes(name));
  const missing = registered.filter((name) => !found.includes(name));
  const problems: string[] = [];
  if (unknown.length > 0) {
    problems.push(
      "unregistered app(s) under examples/: " +
        unknown.join(", ") +
        " — add them to SHIPPED_APPS in packages/analyze/test-fixtures/apps.ts so the analyzer gates cover them",
    );
  }
  if (missing.length > 0) {
    problems.push(
      "registered app(s) missing from examples/: " +
        missing.join(", ") +
        " — renamed? update SHIPPED_APPS in packages/analyze/test-fixtures/apps.ts",
    );
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return SHIPPED_APPS;
}

/** Absolute directories of every shipped app, checked against the registry. */
export function shippedAppDirectories(repoRoot: string): string[] {
  return shippedApps(repoRoot).map((app) => join(repoRoot, "examples", app.name));
}

/**
 * Absolute directories of the apps that declare `surface`, after checking each one really ships
 * it: a surface that disappeared from an app would otherwise shrink the gate to nothing.
 */
export function appsWithSurface(repoRoot: string, surface: AppSurface): string[] {
  const apps = shippedApps(repoRoot).filter((app) => app.surfaces.includes(surface));
  if (apps.length === 0) {
    throw new Error(
      'no shipped app declares the "' +
        surface +
        '" surface in SHIPPED_APPS; the gate would check nothing (packages/analyze/test-fixtures/apps.ts)',
    );
  }
  const expected = surfacePaths(surface);
  const problems: string[] = [];
  const directories: string[] = [];
  for (const app of apps) {
    const directory = join(repoRoot, "examples", app.name);
    if (!expected.some((path) => existsSync(join(directory, path)))) {
      problems.push(
        "examples/" +
          app.name +
          ' declares the "' +
          surface +
          '" surface but ships none of: ' +
          expected.join(", ") +
          " — fix the app or update SHIPPED_APPS",
      );
      continue;
    }
    directories.push(directory);
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return directories;
}
