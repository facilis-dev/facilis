import { describe, expect, it } from "vitest";
import { TEMPLATE_PACKAGES } from "./facilis-template";
import { FRAMEWORK_TABLE_PACKAGES, frameworkProjectFiles } from "./framework-sources";

// The IDE's app tsconfig is a browser program with no Node types, so a literal
// `import "node:fs"` would pull @types/node in and clash with the DOM/vendor typings
// (D-086). Load only the narrow surface the drift guard needs, through a non-literal
// specifier, exactly as release-git.test.ts does.
interface NodeFs {
  readdirSync(path: string, options: { recursive: true }): string[];
  readFileSync(path: string, encoding: "utf8"): string;
}
interface NodePath {
  join(...parts: string[]): string;
}
interface NodeUrl {
  fileURLToPath(url: URL): string;
}
const loadNode = (specifier: string): Promise<unknown> => import(specifier);
const { readdirSync, readFileSync } = (await loadNode("node:fs")) as NodeFs;
const { fileURLToPath } = (await loadNode("node:url")) as NodeUrl;
const { join } = (await loadNode("node:path")) as NodePath;

const files = frameworkProjectFiles();
const paths = [...files.keys()];

describe("framework project files", () => {
  it("maps only auth and db sources to their installed paths", () => {
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      const installed =
        path.startsWith("node_modules/@facilis.dev/auth/") ||
        path.startsWith("node_modules/@facilis.dev/db/");
      expect(installed, path).toBe(true);
    }
  });

  it("skips test files and ships only non-empty sources", () => {
    expect(paths.some((path) => path.includes(".test.") || path.includes(".spec."))).toBe(false);
    for (const [path, source] of files) expect(source.length, path).toBeGreaterThan(0);
  });

  it("carries the manifests and the table modules the analyzer resolves through", () => {
    for (const packageName of FRAMEWORK_TABLE_PACKAGES) {
      const prefix = "node_modules/@facilis.dev/" + packageName;
      // package.json is what resolvePackage() reads for the package's exports entry.
      expect(files.has(prefix + "/package.json"), packageName).toBe(true);
      expect(files.has(prefix + "/src/index.ts"), packageName).toBe(true);
    }
    expect(files.has("node_modules/@facilis.dev/auth/src/tables.ts")).toBe(true);
    expect(files.has("node_modules/@facilis.dev/db/src/files.ts")).toBe(true);
  });

  it("is deterministic and sorted", () => {
    expect([...frameworkProjectFiles().keys()]).toEqual(paths);
    expect(paths).toEqual(paths.toSorted((left, right) => left.localeCompare(right)));
  });
});

// Why this guard: framework tables reach the graph only because this module inlines their
// package. The list is derived here from the packages' own sources, not restated: a table that
// moves into another installed package fails until the list and the glob follow, and a listed
// package that stops declaring tables fails the same way (#346).
describe("framework table package drift", () => {
  const packagesRoot = fileURLToPath(new URL("../../../packages/", import.meta.url));
  const tableDeclaration = /pgTable\(\s*["'`]/;

  /** Every package under packages/ whose sources declare a pgTable, from the sources alone. */
  function declaringPackages(): string[] {
    const names = new Set<string>();
    for (const file of readdirSync(packagesRoot, { recursive: true })) {
      const [name, second, ...rest] = file.split(/[\\/]/);
      if (name === undefined || second !== "src" || rest.length === 0) continue;
      if (!file.endsWith(".ts") || /\.(test|spec)\.ts$/.test(file)) continue;
      if (tableDeclaration.test(readFileSync(join(packagesRoot, file), "utf8"))) names.add(name);
    }
    return [...names].toSorted((left, right) => left.localeCompare(right));
  }

  it("derives the list from the installed packages' own sources", () => {
    // i18n-db also declares tables, but no template installs it: only an installed package can
    // put a table in the graph, so only those may appear here.
    const installed = declaringPackages().filter((name) =>
      (TEMPLATE_PACKAGES as readonly string[]).includes(name),
    );
    expect([...FRAMEWORK_TABLE_PACKAGES].toSorted()).toEqual(installed);
  });

  it("inlines exactly the packages the list names", () => {
    // The other half of the derivation: the literal glob cannot be generated, so a package
    // added to the list (or dropped from it) without a matching pattern fails here.
    const inlined = new Set(
      paths
        .filter((path) => path.startsWith("node_modules/@facilis.dev/"))
        .map((path) => path.split("/")[2])
        .filter((name) => name !== undefined),
    );
    expect([...inlined].toSorted()).toEqual([...FRAMEWORK_TABLE_PACKAGES].toSorted());
  });

  it("only lists packages the template actually installs", () => {
    for (const name of FRAMEWORK_TABLE_PACKAGES) expect(TEMPLATE_PACKAGES).toContain(name);
  });
});
