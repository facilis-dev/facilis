import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { PROJECT_LAYOUT } from "./layout.ts";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * The quoted literals the layout contract owns (#348).
 *
 * They are matched with their opening quote so a longer path may embed the same text (a
 * template glob that names the example's own tree is a different fact). The bare token
 * "locales" is also the config section and protocol field name, so the contract checks its
 * directory form.
 */
const CONTRACT_LITERALS = [
  '"server/routes/"',
  '"server/api/"',
  '"db/schema.ts"',
  '"db/views',
  '"locales/',
];

/**
 * The contract's whole paths, derived rather than restated (#351): a path added to
 * `PROJECT_LAYOUT` is guarded from the moment it is declared. A surface *kind* ("plugin") is
 * not a path, so only a value with a separator or a file extension becomes a literal.
 */
function contractPathLiterals(): string[] {
  const paths = new Set<string>();
  const collect = (value: unknown): void => {
    if (typeof value === "string") {
      if (value.includes("/") || value.endsWith(".ts")) paths.add('"' + value + '"');
      return;
    }
    if (Array.isArray(value)) for (const entry of value) collect(entry);
    else if (typeof value === "object" && value !== null) {
      for (const entry of Object.values(value)) collect(entry);
    }
  };
  collect(PROJECT_LAYOUT);
  return [...paths].toSorted((left, right) => left.localeCompare(right));
}

/** Production sources: every package's src plus the IDE's application code. */
const SCANNED_TREES = [
  ...readdirSync(join(REPO_ROOT, "packages"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join("packages", entry.name, "src")),
  join("ide", "src"),
];

/**
 * The IDE's project-facing layer, where this child owns the whole-path rule (#351): the
 * analysis selection, the template wiring and the prerender write. The rest of the IDE and
 * the analyzer's own passes still restate a handful of contract paths; widening the whole-path
 * rule to them is the repository-gates child of the epic (#352), not this one.
 */
const DERIVED_LITERAL_TREES = [join("ide", "src", "facilis")];

/**
 * Tests, fixtures and the contract module itself are the allowed homes for these strings.
 * The IDE's i18n catalogues are user-facing copy that quotes a path to the user ("db/views/
 * {slug}.ts"), not a discovery decision, so they are out of scope too.
 */
function isExcluded(projectPath: string): boolean {
  return (
    projectPath === join("packages", "analyze", "src", "layout.ts") ||
    /\.(test|spec)\.tsx?$/.test(projectPath) ||
    /fixture/i.test(projectPath) ||
    projectPath.startsWith(join("ide", "src", "i18n"))
  );
}

function sourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(join(REPO_ROOT, directory), { recursive: true }) as string[]) {
    const projectPath = join(directory, name);
    if (!projectPath.endsWith(".ts") && !projectPath.endsWith(".tsx")) continue;
    if (isExcluded(projectPath)) continue;
    if (statSync(join(REPO_ROOT, projectPath)).isDirectory()) continue;
    files.push(projectPath);
  }
  return files;
}

function offendersIn(trees: readonly string[], literals: readonly string[]): string[] {
  const offenders: string[] = [];
  for (const tree of trees) {
    for (const projectPath of sourceFiles(tree)) {
      const source = readFileSync(join(REPO_ROOT, projectPath), "utf8");
      for (const literal of literals) {
        if (source.includes(literal)) offenders.push(projectPath + " -> " + literal);
      }
    }
  }
  return offenders;
}

describe("layout contract guard", () => {
  it("derives whole-path literals from the contract", () => {
    const literals = contractPathLiterals();
    expect(literals).toContain('"db/schema.ts"');
    expect(literals).toContain('"server/routes/"');
    expect(literals).toContain('"facilis.config.ts"');
    expect(literals).not.toContain('"plugin"');
  });

  it("keeps every layout literal inside the layout module", () => {
    expect(offendersIn(SCANNED_TREES, CONTRACT_LITERALS)).toEqual([]);
  });

  it("keeps every contract path out of the IDE's project-facing layer (#351)", () => {
    expect(offendersIn(DERIVED_LITERAL_TREES, contractPathLiterals())).toEqual([]);
  });
});
