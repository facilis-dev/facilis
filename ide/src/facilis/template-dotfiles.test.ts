// The build guard for #301: a template's dotfiles must be plain `?raw` imports.
//
// Vite's `import.meta.glob` resolves a pattern naming ".gitignore" under Vitest but emits
// nothing in a production build, so a template that relies on the glob ships no ignore
// rules — and the failure is invisible to every runtime test. This reads the template
// modules themselves: each example dotfile has to be imported, and no glob pattern may
// name one.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface DotfileCase {
  module: string;
  example: string;
  dotfiles: readonly string[];
}

const CASES: readonly DotfileCase[] = [
  { module: "example-template.ts", example: "todo-app", dotfiles: [".gitignore", ".env.example"] },
  {
    module: "starter-template.ts",
    example: "starter-app",
    dotfiles: [".gitignore", ".env.example"],
  },
  { module: "docs-template.ts", example: "docs-app", dotfiles: [".gitignore"] },
  { module: "showcase-template.ts", example: "showcase-app", dotfiles: [".gitignore"] },
];

function sourceOf(module: string): string {
  return readFileSync(join(import.meta.dirname, module), "utf8");
}

/** The glob's pattern entries: the quoted array lines, one path per file. */
function globPatternLines(source: string): string[] {
  return source
    .split("\n")
    .filter((line) => line.trim().startsWith('"') && line.trim().endsWith('",'));
}

describe("template dotfiles", () => {
  for (const testCase of CASES) {
    it(`${testCase.example}: imports its dotfiles instead of globbing them`, () => {
      const source = sourceOf(testCase.module);
      // A pattern naming a dotfile compiles to nothing: the build silently drops it.
      const patterns = globPatternLines(source);
      for (const dotfile of testCase.dotfiles) {
        expect(source, testCase.module + " must import " + dotfile).toContain(
          "examples/" + testCase.example + "/" + dotfile + "?raw",
        );
        const globbed = patterns.some((line) =>
          line.includes("examples/" + testCase.example + "/" + dotfile + '"'),
        );
        expect(globbed, testCase.module + " must not glob " + dotfile).toBe(false);
      }
    });
  }
});
