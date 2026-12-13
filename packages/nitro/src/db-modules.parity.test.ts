/**
 * Parity between the analyzer and the generated database modules (#350): for one fixture tree,
 * the module the runtime imports and the files the analyzer reads must be the same set, and the
 * names must match. This is the regression test for the drift the issue describes (a moved
 * schema mounting an empty one, a nested view never created).
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyzeDirectory } from "@facilis.dev/analyze/node";

import {
  discoverSchemaEntry,
  discoverViewFiles,
  renderDbSchemaModule,
  renderDbViewsModule,
} from "./db-modules.ts";

const TEMP_DIRS: string[] = [];

function write(directory: string, relativePath: string, content: string): void {
  mkdirSync(join(directory, dirname(relativePath)), { recursive: true });
  writeFileSync(join(directory, relativePath), content);
}

function viewFile(name: string): string {
  const declaration = ' = defineView({ name: "' + name + '", columns: {}, query: "select 1" });';
  return 'import { defineView } from "@facilis.dev/db";\nexport const ' + name + declaration;
}

function fixtureProject(): string {
  const directory = mkdtempSync(join(tmpdir(), "facilis-db-parity-"));
  TEMP_DIRS.push(directory);
  write(
    directory,
    "db/schema/index.ts",
    'import { pgTable, text } from "drizzle-orm/pg-core";\n' +
      'export const widgets = pgTable("widgets", { id: text("id") });\n',
  );
  write(directory, "db/views.ts", viewFile("summary"));
  write(directory, "db/views/reports/monthly.ts", viewFile("monthly"));
  write(directory, "db/views/reports/monthly.test.ts", viewFile("ignored"));
  return directory;
}

function importedFiles(directory: string, code: string): string[] {
  return [...code.matchAll(/from "([^"]+)"/g)]
    .map((match) =>
      relative(directory, match[1] ?? "")
        .split(sep)
        .join("/"),
    )
    .toSorted((left, right) => left.localeCompare(right));
}

afterEach(() => {
  for (const directory of TEMP_DIRS.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("analyzer and generated modules agree (#350)", () => {
  it("discovers the same view files and the same view names", () => {
    const directory = fixtureProject();
    const analysis = analyzeDirectory(directory);
    const rendered = renderDbViewsModule(directory);
    const files = discoverViewFiles(directory);

    expect(importedFiles(directory, rendered)).toEqual(files);
    expect(files).toEqual(["db/views.ts", "db/views/reports/monthly.ts"]);

    const analyzedSources = [...new Set(analysis.views.map((view) => view.source.file))].toSorted(
      (left, right) => left.localeCompare(right),
    );
    expect(analyzedSources).toEqual(files);

    const analyzedNames = analysis.views.map((view) => view.name).toSorted();
    const renderedNames = files
      .map((file) => /name:\s*"([^"]+)"/.exec(readFileSync(join(directory, file), "utf8"))?.[1])
      .toSorted();
    expect(renderedNames).toEqual(analyzedNames);
    expect(analyzedNames).toEqual(["monthly", "summary"]);
  });

  it("imports the same schema entry the analyzer reads tables from", () => {
    const directory = fixtureProject();
    const analysis = analyzeDirectory(directory);
    const entry = discoverSchemaEntry(directory);

    expect(entry).toBe("db/schema/index.ts");
    expect(renderDbSchemaModule(directory)).toContain(join(directory, "db", "schema", "index.ts"));

    const bindings = analysis.tables
      .map((table) => table.binding)
      .filter((binding): binding is string => binding !== null)
      .toSorted();
    const exported = [
      ...readFileSync(join(directory, entry ?? ""), "utf8").matchAll(/export const (\w+)/g),
    ]
      .map((match) => match[1] ?? "")
      .toSorted();
    expect(bindings).toEqual(exported);
    expect(bindings).toEqual(["widgets"]);
  });
});
