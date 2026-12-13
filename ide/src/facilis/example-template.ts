// The IDE's full-stack generated project IS examples/todo-app (D-062): one source of
// truth for the starter app's client, server, schema and i18n catalogues. The example is
// inlined as raw text at IDE build time (Vite import.meta.glob), so editing the example
// changes what "New project" scaffolds, and a drift test fails if a file the template
// needs is missing.
//
// Only the IDE-specific wrappers are written in this package: package.json (workspace
// specs become exact published versions, D-166), tsconfig (extends the repo base), npm
// hooks, the liveness ping route and the HMR hint (see template-overrides.ts).

import { exampleSources } from "./example-sources";
import type { ExampleSources } from "./template-types";
// Dotfiles are plain `?raw` imports, never a glob pattern: Vite's `import.meta.glob`
// matches no dotfile in a production build, so a ".gitignore" pattern silently ships
// nothing — the scaffold then arrives without its ignore rules and the clean-tree gate
// pauses on the install's own output (#301).
import gitignoreSource from "../../../examples/todo-app/.gitignore?raw";
import envExampleSource from "../../../examples/todo-app/.env.example?raw";

const EXAMPLE_DIR = "examples/todo-app/";

/** The example's dotfiles, keyed by their path in the project. */
const DOTFILES: Readonly<Record<string, string>> = {
  ".gitignore": gitignoreSource,
  ".env.example": envExampleSource,
};

// One pattern per layout tree (D-20261213): the schema tree in full, not a single entry file,
// so a split schema or a new view ships; the whole locale folder, not a hand-listed subset.
// Vite requires literal glob patterns, so template-coverage.test.ts proves the coverage file by
// file against the layout contract instead of the patterns being generated from it.
const rawSources = import.meta.glob<string>(
  [
    "../../../examples/todo-app/src/**/*.{ts,tsx,css}",
    "!../../../examples/todo-app/src/**/*.test.*",
    "../../../examples/todo-app/server/**/*.ts",
    "!../../../examples/todo-app/server/**/*.test.*",
    "../../../examples/todo-app/db/**/*.ts",
    "!../../../examples/todo-app/db/**/*.test.*",
    "!../../../examples/todo-app/db/**/*.spec.*",
    "../../../examples/todo-app/locales/**/*.json",
    "../../../examples/todo-app/index.html",
    "../../../examples/todo-app/vite.config.ts",
    "../../../examples/todo-app/facilis.config.ts",
    "../../../examples/todo-app/DESIGN.md",
    "../../../examples/todo-app/package.json",
  ],
  { query: "?raw", import: "default", eager: true },
);

/** The example's sources: every file, and the package.json the generated one is built from. */
export function todoExampleSources(): ExampleSources {
  return exampleSources(rawSources, EXAMPLE_DIR, DOTFILES);
}

/** Every file the template takes from the example, keyed by its path in the project. */
export function exampleProjectFiles(): Record<string, string> {
  return todoExampleSources().files;
}

/** The example's package.json source, the version source for the generated one. */
export function examplePackageJson(): string {
  return todoExampleSources().packageJson;
}
