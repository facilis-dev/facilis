// Turning an eager `?raw` glob of one example directory into the file map a template
// ships. The glob itself stays in the template module, because Vite resolves its patterns
// relative to the importing file; this only strips the example prefix and separates
// package.json, which every template rebuilds instead of copying verbatim
// (template-files.ts).

import type { ExampleSources } from "./template-types";

/**
 * Files of one example, keyed by their project-relative path.
 *
 * `rawSources` is an eager `?raw` glob rooted at `exampleDir` (e.g. "examples/todo-app/");
 * a key may carry the repository path in front of it — the directory's position in the key
 * is what selects a file.
 *
 * `dotfiles` are the example's dotfiles (".gitignore", ".env.example"), passed from plain
 * `?raw` imports by each template. Vite's `import.meta.glob` never matches a dotfile in a
 * production build (#301): a pattern that names ".gitignore" compiles to nothing, while a
 * test-time transform still resolves it, so the drift test stayed green and the scaffold
 * shipped no ignore rules. `scm.init` then seeded its fallback, and the clean-tree gate
 * (D-181) paused the first AI write for the "package-lock.json" the IDE's own install
 * wrote.
 */
export function exampleSources(
  rawSources: Record<string, string>,
  exampleDir: string,
  dotfiles: Readonly<Record<string, string>> = {},
): ExampleSources {
  const files: Record<string, string> = {};
  let packageJson: string | undefined;
  for (const [key, source] of Object.entries(rawSources)) {
    const at = key.lastIndexOf(exampleDir);
    if (at === -1) continue;
    const path = key.slice(at + exampleDir.length);
    if (path === "package.json") packageJson = source;
    else files[path] = source;
  }
  for (const [path, source] of Object.entries(dotfiles)) files[path] = source;
  if (packageJson === undefined) {
    throw new Error("template: " + exampleDir + "package.json not found");
  }
  return { files, packageJson };
}
