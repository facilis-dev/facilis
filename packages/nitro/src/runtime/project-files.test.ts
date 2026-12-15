import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { collectLocaleCatalogs, collectSchemaFiles, readTextFile } from "./project-files.ts";

const projectRoot = fileURLToPath(new URL("../../test-fixtures/project", import.meta.url));

describe("collectSchemaFiles", () => {
  it("returns db/schema.ts and its relative imports, path-sorted", async () => {
    const files = await collectSchemaFiles(projectRoot);
    expect(files.map((file) => file.path)).toEqual(["db/schema.ts", "db/todos.ts"]);
    expect(files[0]?.content).toContain('export * from "./todos"');
  });

  it("follows the folder form of the entry and reports the moved paths (#350)", async () => {
    const directory = mkdtempSync(join(tmpdir(), "facilis-schema-entry-"));
    try {
      mkdirSync(join(directory, "db", "schema"), { recursive: true });
      writeFileSync(join(directory, "db", "schema", "index.ts"), 'export * from "./todos";\n');
      writeFileSync(
        join(directory, "db", "schema", "todos.ts"),
        'export const todos = { name: "todos" };\n',
      );

      const moved = await collectSchemaFiles(directory);
      expect(moved.map((file) => file.path)).toEqual(["db/schema/index.ts", "db/schema/todos.ts"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("returns an empty list when the project has no schema", async () => {
    expect(
      await collectSchemaFiles(
        fileURLToPath(new URL("../../test-fixtures/missing", import.meta.url)),
      ),
    ).toEqual([]);
  });
});

describe("collectLocaleCatalogs", () => {
  it("reads locales/*.json into the catalogs shape", async () => {
    expect(await collectLocaleCatalogs(projectRoot)).toEqual({
      en: { "todos.title": "Title" },
    });
  });

  it("returns {} when there is no locales directory", async () => {
    expect(
      await collectLocaleCatalogs(
        fileURLToPath(new URL("../../test-fixtures/missing", import.meta.url)),
      ),
    ).toEqual({});
  });
});

describe("readTextFile", () => {
  it("returns null instead of throwing for missing files", async () => {
    expect(await readTextFile("/definitely/not/a/file.ts")).toBeNull();
  });
});
