// The IDE runs in a browser, so its module graph must never reach server-only code.
//
// Issue #267: a value import of the "@facilis.dev/core" root barrel dragged packages/db
// (Drizzle, node: builtins) into the Vite dev graph, and only the browser smoke saw it:
// the production build tree-shakes the re-exports away, so a production bundle stayed
// green. This gate walks the IDE's import closure statically instead, so a regression
// fails "pnpm test" and names the chain that brought the module in. Third-party packages
// are not followed: their browser entry is the bundler's contract, ours is not.
import { describe, expect, it } from "vitest";
import { parseSync } from "oxc-parser";

// The app tsconfig is a browser program with no Node types, so load the narrow surface
// this gate needs through a non-literal specifier (same pattern as framework-sources.test.ts).
interface NodeFs {
  existsSync(path: string): boolean;
  readdirSync(path: string, options: { recursive: true }): string[];
  readFileSync(path: string, encoding: "utf8"): string;
  statSync(path: string): { isFile(): boolean };
}
interface NodePath {
  dirname(path: string): string;
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
}
const loadNode = (specifier: string): Promise<unknown> => import(specifier);
const fs = (await loadNode("node:fs")) as NodeFs;
const path = (await loadNode("node:path")) as NodePath;
const { fileURLToPath } = (await loadNode("node:url")) as { fileURLToPath(url: URL): string };

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PACKAGES_ROOT = path.join(REPO_ROOT, "packages");
const IDE_SRC = path.join(REPO_ROOT, "ide/src");
const MODULE_EXTENSIONS = [".ts", ".tsx", ".mts", ".js", ".jsx"];
const TEST_MODULE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const FACILIS_SCOPE = "@facilis.dev/";

/** A module that must not be in the bundle, and the imports that reach it. */
interface Violation {
  module: string;
  chain: string[];
}

/** The ESTree subset of an oxc program this gate reads. */
interface AstNode {
  type: string;
  importKind?: string;
  exportKind?: string;
  source?: { type: string; value?: unknown };
  specifiers?: { type: string; importKind?: string }[];
}

/** Resolve a module path on disk, trying the extensions a bundler would. */
function resolveFile(base: string): string | null {
  const candidates = [
    base,
    ...MODULE_EXTENSIONS.map((extension) => base + extension),
    ...MODULE_EXTENSIONS.map((extension) => path.join(base, "index" + extension)),
  ];
  // A directory can share the specifier ("./templates"), so only a file is a module.
  return (
    candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ??
    null
  );
}

/** The string target of an exports entry (which may be conditional). */
function exportTarget(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value === null || typeof value !== "object") return null;
  for (const condition of ["import", "browser", "default"]) {
    const target = exportTarget((value as Record<string, unknown>)[condition]);
    if (target) return target;
  }
  return null;
}

/** Resolve a "@facilis.dev/<package>[/subpath]" specifier through its exports map. */
function resolveFrameworkPackage(specifier: string): string | null {
  const segments = specifier.slice(FACILIS_SCOPE.length).split("/");
  const packageName = segments[0];
  if (!packageName) return null;
  const directory = path.join(PACKAGES_ROOT, packageName);
  const manifestPath = path.join(directory, "package.json");
  if (!fs.existsSync(manifestPath)) return null;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    exports?: Record<string, unknown>;
    main?: string;
  };
  const subpath = segments.length > 1 ? "./" + segments.slice(1).join("/") : ".";
  const target = manifest.exports?.[subpath] ?? (subpath === "." ? manifest.main : undefined);
  const relativeTarget = exportTarget(target);
  return relativeTarget ? resolveFile(path.join(directory, relativeTarget)) : null;
}

/** Every AST node in the program, whatever its depth. */
function astNodes(node: unknown, found: AstNode[] = []): AstNode[] {
  if (Array.isArray(node)) {
    for (const item of node) astNodes(item, found);
    return found;
  }
  if (node === null || typeof node !== "object") return found;
  const record = node as Record<string, unknown>;
  if (typeof record.type === "string") found.push(record as unknown as AstNode);
  for (const [key, value] of Object.entries(record)) {
    if (key === "type" || key === "start" || key === "end") continue;
    astNodes(value, found);
  }
  return found;
}

function sourceValue(node: AstNode): string | null {
  return typeof node.source?.value === "string" ? node.source.value : null;
}

/** Every specifier the module loads at run time: types and comment text never count. */
function valueSpecifiers(file: string): string[] {
  const program = parseSync(file, fs.readFileSync(file, "utf8")).program;
  const specifiers: string[] = [];
  for (const node of astNodes(program)) {
    if (node.type === "ImportDeclaration") {
      // "import type ..." never reaches the bundle (verbatimModuleSyntax).
      if (node.importKind === "type") continue;
      // "import { type A }" is elided too; a mixed or default import is not.
      const bindings = node.specifiers ?? [];
      const onlyTypes =
        bindings.length > 0 &&
        bindings.every(
          (binding) => binding.type === "ImportSpecifier" && binding.importKind === "type",
        );
      if (onlyTypes) continue;
      const specifier = sourceValue(node);
      if (specifier) specifiers.push(specifier);
    } else if (node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") {
      if (node.exportKind === "type") continue;
      const specifier = sourceValue(node);
      if (specifier) specifiers.push(specifier);
    } else if (node.type === "ImportExpression") {
      const specifier = sourceValue(node);
      if (specifier) specifiers.push(specifier);
    }
  }
  return specifiers;
}

/** Breadth-first walk of the graph, keeping the import chain for every violation. */
function browserGraphViolations(entries: string[]): Violation[] {
  const violations: Violation[] = [];
  const visited = new Set<string>();
  const queue = entries.map((entry) => ({ file: entry, chain: [entry] }));
  const report = (current: { file: string; chain: string[] }, cause: string) => {
    violations.push({
      module: cause,
      chain: current.chain.map((file) => path.relative(REPO_ROOT, file)),
    });
  };
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current.file)) continue;
    visited.add(current.file);
    const relativePath = path.relative(REPO_ROOT, current.file);
    // packages/db is the server package (Drizzle, Node builtins): its presence is the
    // regression, whatever brought it in.
    if (relativePath.startsWith("packages/db/")) {
      report(current, relativePath);
      continue;
    }
    for (const specifier of valueSpecifiers(current.file)) {
      // Vite externalizes a Node builtin to a stub with no named exports: a value import
      // of one is a dev-graph build error, and production tree-shaking can hide it.
      if (specifier.startsWith("node:")) {
        report(current, specifier + " (from " + relativePath + ")");
        continue;
      }
      const resolved = specifier.startsWith(".")
        ? resolveFile(path.join(path.dirname(current.file), specifier))
        : specifier.startsWith(FACILIS_SCOPE)
          ? resolveFrameworkPackage(specifier)
          : null;
      if (!resolved) {
        // A framework specifier that does not resolve is a broken exports map, not a
        // third-party module: fail with it rather than skip the edge.
        if (specifier.startsWith(FACILIS_SCOPE)) report(current, specifier + " (unresolved)");
        continue;
      }
      queue.push({ file: resolved, chain: [...current.chain, resolved] });
    }
  }
  return violations;
}

const entries = fs
  .readdirSync(IDE_SRC, { recursive: true })
  .filter((file) => /\.(?:ts|tsx)$/.test(file) && !TEST_MODULE.test(file))
  .map((file) => path.join(IDE_SRC, file));

describe("IDE browser module graph", () => {
  it("reaches no server-only module and no Node builtin", () => {
    const detail = browserGraphViolations(entries)
      .map((violation) => violation.module + "\n    via " + violation.chain.join("\n    via "))
      .join("\n");
    expect(detail).toBe("");
  });
});
