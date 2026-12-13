import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  PROJECT_LAYOUT,
  isSchemaDeclarationPath,
  isViewDeclarationPath,
  projectPathIn,
  projectRelative,
  resolveSchemaEntry,
  routeDirectoryOf,
  viewDeclarationPaths,
} from "./layout.ts";

const LAYOUT_SOURCE = fileURLToPath(new URL("./layout.ts", import.meta.url));

describe("PROJECT_LAYOUT", () => {
  it("declares the route directories in discovery order", () => {
    expect(PROJECT_LAYOUT.routes.dirs).toEqual(["server/routes/", "server/api/"]);
    expect(PROJECT_LAYOUT.server.root).toBe("server/");
  });

  it("declares every discovery entry and directory", () => {
    expect(PROJECT_LAYOUT.schema.tree).toBe("db/");
    expect(PROJECT_LAYOUT.schema.entry).toBe("db/schema.ts");
    expect(PROJECT_LAYOUT.schema.entries).toEqual(["db/schema.ts", "db/schema/index.ts"]);
    expect(PROJECT_LAYOUT.views.dir).toBe("db/views/");
    expect(PROJECT_LAYOUT.views.entry).toBe("db/views.ts");
    expect(PROJECT_LAYOUT.locales.dir).toBe("locales/");
    expect(PROJECT_LAYOUT.jobs.dir).toBe("server/jobs/");
    expect(PROJECT_LAYOUT.workflows.dir).toBe("server/workflows/");
    expect(PROJECT_LAYOUT.config.file).toBe("facilis.config.ts");
    expect(PROJECT_LAYOUT.config.vite).toBe("vite.config.ts");
    expect(PROJECT_LAYOUT.client).toEqual({
      tree: "src/",
      pages: "src/pages/",
      appFile: "src/app.tsx",
      layouts: "src/layouts/",
      components: "src/components/",
      componentsUi: "src/components/ui/",
    });
  });

  it("declares the non-route server surfaces with their kind", () => {
    expect(PROJECT_LAYOUT.surfaces.map((surface) => surface.kind)).toEqual([
      "plugin",
      "middleware",
      "module",
      "task",
    ]);
    expect(PROJECT_LAYOUT.surfaces.map((surface) => surface.directory)).toEqual([
      "server/plugins/",
      "server/middleware/",
      "server/modules/",
      "server/tasks/",
    ]);
  });

  it("keeps directories trailing-slashed and entry files bare", () => {
    const directories = [
      PROJECT_LAYOUT.server.root,
      ...PROJECT_LAYOUT.routes.dirs,
      ...PROJECT_LAYOUT.surfaces.map((surface) => surface.directory),
      PROJECT_LAYOUT.schema.tree,
      PROJECT_LAYOUT.views.dir,
      PROJECT_LAYOUT.locales.dir,
      PROJECT_LAYOUT.jobs.dir,
      PROJECT_LAYOUT.workflows.dir,
      PROJECT_LAYOUT.client.tree,
      PROJECT_LAYOUT.client.pages,
      PROJECT_LAYOUT.client.layouts,
      PROJECT_LAYOUT.client.components,
      PROJECT_LAYOUT.client.componentsUi,
    ];
    for (const directory of directories) expect(directory.endsWith("/")).toBe(true);
    for (const entry of [
      PROJECT_LAYOUT.schema.entry,
      PROJECT_LAYOUT.views.entry,
      PROJECT_LAYOUT.client.appFile,
    ]) {
      expect(entry.endsWith("/")).toBe(false);
    }
  });

  it("imports no Node builtin, so the analyzer worker can load it", () => {
    const source = readFileSync(LAYOUT_SOURCE, "utf8");
    expect(source.includes('from "node:')).toBe(false);
    expect(source.includes("require(")).toBe(false);
  });
});

describe("projectPathIn", () => {
  it("returns the path unchanged at the file-map root", () => {
    expect(projectPathIn("", PROJECT_LAYOUT.schema.tree)).toBe("db/");
  });

  it("prefixes the root with exactly one slash", () => {
    expect(projectPathIn("app", PROJECT_LAYOUT.views.dir)).toBe("app/db/views/");
    expect(projectPathIn("app/", PROJECT_LAYOUT.views.dir)).toBe("app/db/views/");
  });
});

describe("projectRelative", () => {
  it("returns the path unchanged at the file-map root", () => {
    expect(projectRelative("", "db/schema.ts")).toBe("db/schema.ts");
  });

  it("strips the root prefix, with or without its trailing slash", () => {
    expect(projectRelative("app", "app/db/schema.ts")).toBe("db/schema.ts");
    expect(projectRelative("app/", "app/db/schema.ts")).toBe("db/schema.ts");
  });

  it("leaves a path outside the root alone", () => {
    expect(projectRelative("app", "other/db/schema.ts")).toBe("other/db/schema.ts");
  });
});

describe("resolveSchemaEntry", () => {
  it("prefers the single-file form", () => {
    expect(resolveSchemaEntry((path) => path === "db/schema.ts")).toBe("db/schema.ts");
  });

  it("falls back to the folder form", () => {
    expect(resolveSchemaEntry((path) => path === "db/schema/index.ts")).toBe("db/schema/index.ts");
  });

  it("returns undefined when neither entry resolves", () => {
    expect(resolveSchemaEntry((path) => path === "db/schema/tables.ts")).toBeUndefined();
  });
});

describe("schema and view declaration paths", () => {
  it("treats the whole db/ tree as schema declarations", () => {
    expect(isSchemaDeclarationPath("db/schema/index.ts")).toBe(true);
    expect(isSchemaDeclarationPath("db/tables/todos.ts")).toBe(true);
    expect(isSchemaDeclarationPath("src/db/schema.ts")).toBe(false);
  });

  it("accepts db/views.ts and db/views/** at any depth, excluding tests", () => {
    expect(isViewDeclarationPath("db/views.ts")).toBe(true);
    expect(isViewDeclarationPath("db/views/reports/monthly.ts")).toBe(true);
    expect(isViewDeclarationPath("db/views/reports/monthly.test.ts")).toBe(false);
    expect(isViewDeclarationPath("db/views.tsx")).toBe(false);
    expect(isViewDeclarationPath("db/other/active.ts")).toBe(false);
  });

  it("collects one path-sorted list with db/views.ts first, deduped", () => {
    expect(
      viewDeclarationPaths([
        "db/views/b.ts",
        "db/views.ts",
        "db/views/b.ts",
        "db/views/reports/a.ts",
        "db/views/a.test.ts",
        "db/schema.ts",
      ]),
    ).toEqual(["db/views.ts", "db/views/b.ts", "db/views/reports/a.ts"]);
  });
});

describe("routeDirectoryOf", () => {
  it("finds the owning route directory", () => {
    expect(routeDirectoryOf("server/routes/api/todos/index.get.ts")).toBe("server/routes/");
    expect(routeDirectoryOf("server/api/health.get.ts")).toBe("server/api/");
  });

  it("does not route a file outside the declared directories", () => {
    expect(routeDirectoryOf("server/endpoints/health.get.ts")).toBeUndefined();
    expect(routeDirectoryOf("src/app.tsx")).toBeUndefined();
  });
});
