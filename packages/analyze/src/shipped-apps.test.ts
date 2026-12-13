/**
 * The shipped-app registry fails in both directions (issue #352): an example directory the table
 * does not know is never skipped silently, and a table row whose app lost its surface fails while
 * naming the path it expected.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import {
  appsWithSurface,
  SHIPPED_APPS,
  shippedAppDirectories,
  shippedApps,
} from "../test-fixtures/apps.ts";

/** A repo skeleton with one directory per given example app, and the app's relative directories. */
function fixtureRepo(apps: Record<string, readonly string[]>): string {
  const root = mkdtempSync(join(tmpdir(), "facilis-shipped-apps-"));
  mkdirSync(join(root, "examples"), { recursive: true });
  for (const [name, directories] of Object.entries(apps)) {
    mkdirSync(join(root, "examples", name), { recursive: true });
    for (const directory of directories) {
      mkdirSync(join(root, "examples", name, directory), { recursive: true });
    }
  }
  return root;
}

/** Walk up from this file so the gate does not depend on the process cwd. */
function repositoryRoot(): string {
  let current = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(current, "pnpm-workspace.yaml"))) return current;
    const parent = dirname(current);
    if (parent === current) throw new Error("cannot locate the repo root from " + import.meta.url);
    current = parent;
  }
}

const REPO_ROOT = repositoryRoot();

describe("shipped app registry (issue #352)", () => {
  const created: string[] = [];
  afterEach(() => {
    for (const root of created.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it("runs over the real examples and finds the route apps", () => {
    expect(shippedAppDirectories(REPO_ROOT).length).toBe(SHIPPED_APPS.length);
    expect(appsWithSurface(REPO_ROOT, "routes").length).toBeGreaterThan(0);
  });

  it("names an example directory the registry does not know", () => {
    const root = fixtureRepo({ "ghost-app": ["src"] });
    created.push(root);
    expect(() => shippedApps(root)).toThrow(/ghost-app/);
    expect(() => shippedApps(root)).toThrow(/SHIPPED_APPS/);
  });

  it("names a registered app that disappeared from examples/", () => {
    const root = fixtureRepo({});
    created.push(root);
    expect(() => shippedApps(root)).toThrow(new RegExp(SHIPPED_APPS[0]?.name ?? "docs-app"));
  });

  it("names the surface path an app stopped shipping", () => {
    const apps = Object.fromEntries(SHIPPED_APPS.map((app) => [app.name, [] as string[]]));
    const root = fixtureRepo(apps);
    created.push(root);
    // todo-app declares the jobs surface; an empty app directory no longer ships it.
    expect(() => appsWithSurface(root, "jobs")).toThrow(/examples\/todo-app/);
    expect(() => appsWithSurface(root, "jobs")).toThrow(/server\/jobs\//);
  });

  it("returns every app that ships its declared surface", () => {
    const root = fixtureRepo({
      "docs-app": [],
      "showcase-app": [],
      "starter-app": ["facilis.config.ts"],
      "todo-app": ["facilis.config.ts"],
    });
    created.push(root);
    expect(appsWithSurface(root, "config").map((app) => app.slice(root.length))).toEqual([
      "/examples/starter-app",
      "/examples/todo-app",
    ]);
  });
});
