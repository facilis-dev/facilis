/**
 * D-20261213 layout-drift gate (#349): the shipped apps must produce zero drift, and every
 * probe of epic #346 must fail loudly — the analyzer's gate mode exits non-zero — instead of
 * silently blanking a surface. This gate runs the real analyzer and the real CLI entry point,
 * so a regression in either the fact pipeline or the exit code shows up in CI.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { shippedAppDirectories } from "../test-fixtures/apps.ts";
import { analyzeProject } from "./analyze.ts";
import { loadProjectFiles } from "./fs.ts";
import { createOxcParser } from "./node.ts";
import { LAYOUT_DRIFT } from "./passes/layout-drift.ts";
import type { Diagnostic } from "./types.ts";

const PARSER = createOxcParser();
const DRIFT_CODES = Object.values(LAYOUT_DRIFT) as readonly string[];

/** Walk up from this file so the gate does not depend on the process cwd. */
function repositoryRoot(): string {
  let current = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (readdirSync(current).includes("pnpm-workspace.yaml")) return current;
    const parent = dirname(current);
    if (parent === current) throw new Error("cannot locate the repo root from " + import.meta.url);
    current = parent;
  }
}

const REPO_ROOT = repositoryRoot();

/**
 * The relocation probes re-analyze the whole todo-app once per probe, so this one test does
 * four times the work of a single gate and crossed the package's 60 s ceiling on a CI runner
 * (measured 46 s locally, cold). It carries its own budget instead of widening everyone's.
 */
const RELOCATION_PROBES_TIMEOUT_MS = 180_000;

function driftOf(files: ReadonlyMap<string, string>): Diagnostic[] {
  return analyzeProject({ files, parser: PARSER }).diagnostics.filter((entry) =>
    DRIFT_CODES.includes(entry.code),
  );
}

function moved(files: ReadonlyMap<string, string>, from: string, to: string): Map<string, string> {
  return new Map(
    [...files].map(([path, source]) => [
      path.startsWith(from) ? to + path.slice(from.length) : path,
      source,
    ]),
  );
}

const CORE = 'import { defineConfig, defineAuthorizedHandler } from "@facilis.dev/core";\n';
const AUTH = 'auth: { defaultRole: "user", roles: { user: [] } }';

function config(sections = ""): string {
  return (
    CORE +
    "export default defineConfig({ " +
    AUTH +
    (sections.length > 0 ? ", " + sections : "") +
    " });\n"
  );
}

describe("layout-drift gate (D-20261213)", () => {
  it("reports the shipped apps as drift-free", () => {
    const apps = shippedAppDirectories(REPO_ROOT);
    expect(apps.length, "no app under examples/").toBeGreaterThan(0);
    const findings: string[] = [];
    for (const app of apps) {
      for (const entry of driftOf(loadProjectFiles(app))) {
        findings.push(app.slice(REPO_ROOT.length + 1) + ": " + entry.code + " " + entry.message);
      }
    }
    expect(findings, "a shipped app must declare a layout the framework discovers").toEqual([]);
  });

  it("fails loudly on every relocation probe of the epic", () => {
    const todoApp = loadProjectFiles(join(REPO_ROOT, "examples/todo-app"));
    const probes: {
      readonly name: string;
      readonly files: ReadonlyMap<string, string>;
      readonly code: string;
      readonly expected: string;
      readonly observed: string;
    }[] = [
      {
        name: "server/routes -> server/endpoints",
        files: moved(todoApp, "server/routes/", "server/endpoints/"),
        code: LAYOUT_DRIFT.routesOutsideRouteDirs,
        expected: "server/routes/",
        observed: "server/endpoints/",
      },
      {
        name: "db -> database",
        files: moved(todoApp, "db/", "database/"),
        code: LAYOUT_DRIFT.tablesUnresolved,
        expected: "db/schema.ts",
        observed: "dbTables",
      },
      {
        // The folder form db/schema/index.ts is a supported entry (#350); a schema that keeps
        // the db/ tree but leaves neither entry in place is what must fail.
        name: "db/schema.ts -> db/tables/schema.ts",
        files: moved(todoApp, "db/schema.ts", "db/tables/schema.ts"),
        code: LAYOUT_DRIFT.schemaUnresolved,
        expected: "db/schema/index.ts",
        observed: "db/tables/schema.ts",
      },
      {
        name: "server/jobs -> server/queues",
        files: moved(todoApp, "server/jobs/", "server/queues/"),
        code: LAYOUT_DRIFT.jobsUnresolved,
        expected: "server/jobs/",
        observed: "server/queues/",
      },
    ];
    for (const probe of probes) {
      const diagnostics = driftOf(probe.files);
      const hit = diagnostics.find((entry) => entry.code === probe.code);
      expect(hit, probe.name + " produced no " + probe.code).toBeDefined();
      expect(hit?.severity, probe.name).toBe("error");
      expect(hit?.message, probe.name).toContain(probe.expected);
    }
  }, RELOCATION_PROBES_TIMEOUT_MS);

  it("fails loudly on the surfaces the todo-app does not use", () => {
    const locales = driftOf(
      new Map([
        ["facilis.config.ts", config('i18n: { locales: ["en", "it"] }')],
        ["locales/en.json", '{ "a": "A" }'],
      ]),
    );
    expect(locales.map((entry) => entry.code)).toEqual([LAYOUT_DRIFT.localesUnresolved]);
    expect(locales[0]?.message).toContain("locales/it.json");

    // A nested view is no longer drift: analysis and the generated views module share one
    // discovery predicate, so db/views/reports/active.ts is both analyzed and created (#350).
    const view = driftOf(
      new Map([
        [
          "db/schema.ts",
          'import { pgTable, text } from "drizzle-orm/pg-core";\nexport const todos = pgTable("todos", { id: text("id") });\n',
        ],
        [
          "db/views/reports/active.ts",
          'import { sql } from "drizzle-orm";\nimport { defineView } from "@facilis.dev/db";\nexport const active = defineView({ name: "active", query: sql`select 1` });\n',
        ],
      ]),
    );
    expect(view).toEqual([]);
  });

  it("exits non-zero in gate mode when a tree moved", () => {
    const directory = mkdtempSync(join(tmpdir(), "facilis-layout-drift-"));
    try {
      mkdirSync(join(directory, "server", "endpoints"), { recursive: true });
      writeFileSync(join(directory, "facilis.config.ts"), config());
      writeFileSync(
        join(directory, "server", "endpoints", "todos.get.ts"),
        CORE +
          "export default defineAuthorizedHandler({ permission: [], dbTables: [] }, async () => ({}));\n",
      );
      const script = join(REPO_ROOT, "packages", "analyze", "scripts", "analyze.ts");
      let failure: { status?: number | null; stderr?: string } | undefined;
      try {
        execFileSync(
          process.execPath,
          ["--experimental-strip-types", script, "--gate", directory],
          { encoding: "utf8", stdio: "pipe" },
        );
      } catch (error) {
        failure = error as { status?: number | null; stderr?: string };
      }
      expect(failure, "gate mode must exit non-zero on a layout drift").toBeDefined();
      expect(failure?.status).not.toBe(0);
      expect(String(failure?.stderr)).toContain(LAYOUT_DRIFT.routesOutsideRouteDirs);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("exits zero in gate mode on a correct layout", () => {
    const app = join(REPO_ROOT, "examples", "starter-app");
    expect(existsSync(join(app, "facilis.config.ts"))).toBe(true);
    const script = join(REPO_ROOT, "packages", "analyze", "scripts", "analyze.ts");
    expect(() =>
      execFileSync(process.execPath, ["--experimental-strip-types", script, "--gate", app], {
        encoding: "utf8",
        stdio: "pipe",
      }),
    ).not.toThrow();
  });
});
