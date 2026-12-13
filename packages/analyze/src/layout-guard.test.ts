import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/**
 * The quoted literals the layout contract owns (#348).
 *
 * They are matched with their opening quote so a longer path may embed the same text (a
 * template glob such as "../../../examples/todo-app/db/schema.ts" is a different fact). The
 * bare token "locales" is also the config section and protocol field name, so the contract
 * checks its directory form.
 */
const CONTRACT_LITERALS = [
  '"server/routes/"',
  '"server/api/"',
  '"db/schema.ts"',
  '"db/views',
  '"locales/',
];

/** Production sources: every package's src plus the IDE's application code. */
const SCANNED_TREES = [
  ...readdirSync(join(REPO_ROOT, "packages"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join("packages", entry.name, "src")),
  join("ide", "src"),
];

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

describe("layout contract guard", () => {
  it("keeps every layout literal inside the layout module", () => {
    const offenders: string[] = [];
    for (const tree of SCANNED_TREES) {
      for (const projectPath of sourceFiles(tree)) {
        const source = readFileSync(join(REPO_ROOT, projectPath), "utf8");
        for (const literal of CONTRACT_LITERALS) {
          if (source.includes(literal)) {
            offenders.push(projectPath + " -> " + literal);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
