import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import {
  collectProjectModules,
  discoverSchemaEntry,
  discoverViewFiles,
  renderDbSchemaModule,
  renderDbViewsModule,
} from "./db-modules.ts";

const projectRoot = fileURLToPath(new URL("../test-fixtures/project", import.meta.url));

const TEMP_DIRS: string[] = [];

function tempProject(): string {
  const directory = mkdtempSync(join(tmpdir(), "facilis-db-modules-"));
  TEMP_DIRS.push(directory);
  return directory;
}

function write(directory: string, relativePath: string, content = "export {};\n"): void {
  mkdirSync(join(directory, dirname(relativePath)), { recursive: true });
  writeFileSync(join(directory, relativePath), content);
}

const TABLE =
  'import { pgTable, text } from "drizzle-orm/pg-core";\n' +
  'export const todo = pgTable("todo", { id: text("id") });\n';
const VIEW =
  'import { defineView } from "@facilis.dev/db";\n' +
  'export const v = defineView({ name: "v", query: "select 1" });\n';

afterEach(() => {
  for (const directory of TEMP_DIRS.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("collectProjectModules", () => {
  it("lists .ts modules depth-first and sorted, as project-relative paths", () => {
    const directory = tempProject();
    write(directory, "db/views/b.ts");
    write(directory, "db/views/a.ts");
    write(directory, "db/views/nested/c.ts");
    write(directory, "db/views/readme.md");

    expect(collectProjectModules(directory, "db/views/")).toEqual([
      "db/views/a.ts",
      "db/views/b.ts",
      "db/views/nested/c.ts",
    ]);
  });

  it("returns an empty list for a missing directory", () => {
    expect(collectProjectModules(tempProject(), "db/views/")).toEqual([]);
  });
});

describe("discoverSchemaEntry", () => {
  it("resolves the single-file form first", () => {
    expect(discoverSchemaEntry(projectRoot)).toBe("db/schema.ts");
  });

  it("resolves the folder form when the file form is absent", () => {
    const directory = tempProject();
    write(directory, "db/schema/index.ts", TABLE);
    expect(discoverSchemaEntry(directory)).toBe("db/schema/index.ts");
  });

  it("returns undefined when neither form resolves", () => {
    const directory = tempProject();
    write(directory, "db/schema/tables.ts", TABLE);
    expect(discoverSchemaEntry(directory)).toBeUndefined();
  });
});

describe("renderDbSchemaModule", () => {
  it("imports the resolved entry", () => {
    const directory = tempProject();
    write(directory, "db/schema/index.ts", TABLE);

    const code = renderDbSchemaModule(directory);
    expect(code).toContain("import * as schema from");
    expect(code).toContain(join(directory, "db", "schema", "index.ts"));
    expect(code).toContain("export default schema;");
  });

  it("fails loudly, naming both entry paths, when db/** declares tables but no entry resolves", () => {
    const directory = tempProject();
    write(directory, "db/schema/tables.ts", TABLE);

    expect(() => renderDbSchemaModule(directory)).toThrow("db/schema.ts");
    expect(() => renderDbSchemaModule(directory)).toThrow("db/schema/index.ts");
    expect(() => renderDbSchemaModule(directory)).toThrow("db/schema/tables.ts");
  });

  it("renders an empty schema for a project that declares no tables", () => {
    const directory = tempProject();
    write(directory, "src/app.tsx");

    expect(renderDbSchemaModule(directory)).toBe("export default {};");
  });

  it("does not fail on a view-only db/ tree: a schema entry is what declares tables", () => {
    const directory = tempProject();
    write(directory, "db/views.ts", VIEW);

    expect(renderDbSchemaModule(directory)).toBe("export default {};");
  });
});

describe("discoverViewFiles", () => {
  it("collects db/views.ts and db/views/** at any depth, excluding tests", () => {
    const directory = tempProject();
    write(directory, "db/views.ts");
    write(directory, "db/views/b.ts");
    write(directory, "db/views/a.test.ts");
    write(directory, "db/views/reports/monthly.ts");

    expect(discoverViewFiles(directory)).toEqual([
      "db/views.ts",
      "db/views/b.ts",
      "db/views/reports/monthly.ts",
    ]);
  });

  it("returns an empty list for a project without views", () => {
    expect(discoverViewFiles(tempProject())).toEqual([]);
    expect(discoverViewFiles(projectRoot + "/does-not-exist")).toEqual([]);
  });
});

describe("renderDbViewsModule", () => {
  it("imports every declaration as one namespace, in path order", () => {
    const directory = tempProject();
    write(directory, "db/views.ts");
    write(directory, "db/views/active.ts");
    write(directory, "db/views/reports/monthly.ts");

    const code = renderDbViewsModule(directory);
    const single = code.indexOf(join("db", "views.ts"));
    const active = code.indexOf(join("db", "views", "active.ts"));
    const monthly = code.indexOf(join("db", "views", "reports", "monthly.ts"));
    expect(single).toBeGreaterThan(-1);
    expect(single).toBeLessThan(active);
    expect(active).toBeLessThan(monthly);
    expect(code).toContain("export default [v0, v1, v2];");
  });
});
