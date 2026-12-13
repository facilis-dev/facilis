// Template coverage, both ways (D-20261213, #346).
//
// The generated project IS an example directory (D-062), and each template inlines it with an
// eager `?raw` glob. Vite requires those patterns to be string literals, so they cannot be
// generated from the layout contract; this test is what keeps them honest: every project file
// the contract owns must be inlined (a split schema, a new view file, another locale
// catalogue), and nothing may be inlined that the example does not contain.
//
// The expectation is derived from the same knowledge the analyzer uses — the layout contract
// plus `isAnalysisPath` — so a surface added to the contract without a template pattern fails
// here instead of shipping silent omissions.

import { describe, expect, it } from "vitest";
import { PROJECT_LAYOUT } from "@facilis.dev/analyze/layout";
import type { ProjectTemplate } from "../vv/project-manifest";
import { isAnalysisPath } from "./analyze-files";
import { createDocsTemplate } from "./docs-template";
import { createFacilisTemplate } from "./facilis-template";
import { createShowcaseTemplate } from "./showcase-template";
import { createStarterTemplate } from "./starter-template";
import { templateOverrides } from "./template-overrides";

// The IDE's app tsconfig is a browser program with no Node types, so a literal
// `import "node:fs"` would pull @types/node in and clash with the DOM/vendor typings (D-086).
// Load only the narrow surface the coverage guard needs, through a non-literal specifier,
// exactly as framework-sources.test.ts does.
interface NodeFs {
  readdirSync(path: string, options: { recursive: true }): string[];
  readFileSync(path: string, encoding: "utf8"): string;
}
interface NodeUrl {
  fileURLToPath(url: URL): string;
}
const loadNode = (specifier: string): Promise<unknown> => import(specifier);
const { readdirSync, readFileSync } = (await loadNode("node:fs")) as NodeFs;
const { fileURLToPath } = (await loadNode("node:url")) as NodeUrl;

/** Generated or installed output inside an example: never a template source. */
const SKIPPED_SEGMENTS = new Set([
  "node_modules",
  "dist",
  "coverage",
  ".output",
  ".facilis",
  ".turbo",
  ".vite-cache",
]);

/**
 * The example's files the template ships but the analyzer does not read: the HTML entry and
 * the design contract. Everything else comes from a layout tree or is written by the IDE.
 */
const EXAMPLE_EXTRAS: ReadonlySet<string> = new Set(["index.html", "DESIGN.md"]);

/** The layout trees a generated project inlines verbatim. */
const EXAMPLE_TREES: readonly string[] = [
  PROJECT_LAYOUT.schema.tree,
  PROJECT_LAYOUT.server.root,
  PROJECT_LAYOUT.client.tree,
  PROJECT_LAYOUT.locales.dir,
];

/** Whether a shipped path belongs to the example (not to the IDE's own wrappers). */
function isExamplePath(path: string): boolean {
  return (
    EXAMPLE_EXTRAS.has(path) ||
    path === PROJECT_LAYOUT.config.file ||
    path === PROJECT_LAYOUT.config.vite ||
    EXAMPLE_TREES.some((tree) => path.startsWith(tree))
  );
}

/** Every file of one example, project-relative, artifacts and dependencies excluded. */
function exampleDiskFiles(dir: string): string[] {
  const root = fileURLToPath(new URL("../../../" + dir, import.meta.url));
  return readdirSync(root, { recursive: true })
    .map((path) => path.split(/[\\/]/).join("/"))
    .filter((path) => !path.split("/").some((segment) => SKIPPED_SEGMENTS.has(segment)));
}

const CASES: readonly {
  readonly dir: string;
  readonly template: () => ProjectTemplate;
  readonly overrides: () => readonly string[];
}[] = [
  { dir: "examples/todo-app/", template: createFacilisTemplate, overrides: () => Object.keys(templateOverrides()) },
  { dir: "examples/starter-app/", template: createStarterTemplate, overrides: () => [] },
  { dir: "examples/showcase-app/", template: createShowcaseTemplate, overrides: () => [] },
  { dir: "examples/docs-app/", template: createDocsTemplate, overrides: () => [] },
];

describe.each(CASES)("template coverage: $dir", ({ dir, template, overrides }) => {
  const files = template().files;
  const disk = exampleDiskFiles(dir);
  const shipped = new Set(Object.keys(files));

  it("inlines every project file the analyzer reads (a split schema ships)", () => {
    // package.json and tsconfig.json are rebuilt by the IDE, never copied (template-files.ts).
    const read = disk.filter(
      (path) => isAnalysisPath(path) && path !== "package.json" && path !== "tsconfig.json",
    );
    expect(read.length).toBeGreaterThan(0);
    for (const path of read) expect(shipped.has(path), "missing " + dir + path).toBe(true);
  });

  it("ships no test file from the example", () => {
    const tests = [...shipped].filter(
      (path) => path.includes(".test.") || path.includes(".spec."),
    );
    expect(tests).toEqual([]);
  });

  it("inlines nothing the example does not contain", () => {
    const onDisk = new Set(disk);
    const replaced = new Set(overrides());
    for (const path of shipped) {
      if (!isExamplePath(path) || replaced.has(path)) continue;
      expect(onDisk.has(path), "not in " + dir + ": " + path).toBe(true);
    }
  });

  it("ships the dotfiles from disk, not from a build-time glob (#301)", () => {
    expect(files[".gitignore"]).toBeDefined();
    expect(files[".gitignore"]).toBe(
      readFileSync(fileURLToPath(new URL("../../../" + dir + ".gitignore", import.meta.url)), "utf8"),
    );
    if (disk.includes(".env.example")) {
      expect(files[".env.example"]).toBe(
        readFileSync(
          fileURLToPath(new URL("../../../" + dir + ".env.example", import.meta.url)),
          "utf8",
        ),
      );
    }
  });
});

// The predicate the coverage test trusts for the analyzer side: a nested schema or view file is
// a project file under the contract, so a template that inlines only `db/schema.ts` would fail
// the coverage test above the moment the example splits.
describe("the layout contract covers nested declarations", () => {
  it("accepts a split schema and a nested view, and rejects their tests", () => {
    for (const path of [
      "db/schema.ts",
      "db/schema/index.ts",
      "db/views.ts",
      "db/views/reports/active.ts",
      "locales/en.json",
      "src/pages/todos.tsx",
      "server/routes/api/todos/index.get.ts",
    ]) {
      expect(isAnalysisPath(path), path).toBe(true);
    }
    for (const path of ["db/schema/index.test.ts", "db/views/reports/active.test.ts"]) {
      expect(isAnalysisPath(path), path).toBe(false);
    }
  });
});
