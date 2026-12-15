// An example's package.json IS the generated project's manifest, so its dependency list is
// the product's install surface, not a repo convenience (D-20261213 §1). Every entry an
// example declares ships to users, and a library a Facilis package already owns would
// install a second copy inside pnpm's isolated layout.
//
// This module is the allowlist and the two checks that enforce it; the data lives here so
// adding an entry is a one-line, reviewable change that carries its reason and the change
// that retires it. example-dependency-surface.test.ts reads the four examples and the four
// generated manifests, and scans the examples' sources for bare imports.

/** The decision this list encodes; every violation names it so the fix is one file away. */
export const EXAMPLE_DEPENDENCY_DECISION =
  "docs/decisions/D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface.md";

/** The framework's own scope: any package and subpath under it is always on the surface. */
export const FRAMEWORK_SCOPE = "@facilis.dev/";

/** The only third-party entries every example may declare and import directly. */
export const SURFACE_PACKAGES: readonly string[] = ["react", "react-dom", "vite"];

/** One entry that cannot leave the surface yet, and what removes it (D-20261213 §1). */
export interface DependencyException {
  /** The exact package name, as declared in package.json and imported in source. */
  readonly name: string;
  /** Examples the exception covers; empty means every example. */
  readonly examples: readonly string[];
  /** Why it cannot move behind a Facilis package today. */
  readonly why: string;
  /** The change that retires the entry. */
  readonly retires: string;
}

/** The closed exception list: a new entry needs a new decision. */
export const EXAMPLE_DEPENDENCY_EXCEPTIONS: readonly DependencyException[] = [
  {
    name: "typescript",
    examples: [],
    why: "scripts.typecheck is `tsc -p` and pnpm links binaries from direct dependencies only",
    retires: "an owned `facilis typecheck` runner",
  },
  {
    name: "vitest",
    examples: [],
    why: "scripts.test is `vitest run` and the colocated *.test.ts files import it by name",
    retires: "an owned `facilis test` runner",
  },
  {
    name: "oxlint",
    examples: [],
    why: "scripts.lint is the binary the project's own .bin holds",
    retires: "linting the example from the repo root, or an owned runner",
  },
  {
    name: "@types/react",
    examples: [],
    why: "pnpm exposes no transitive @types, and the project's tsc and the IDE's type service need them (D-034, D-230)",
    retires: "React shipping its own types, or the in-IDE compiler injecting them",
  },
  {
    name: "@types/react-dom",
    examples: [],
    why: "pnpm exposes no transitive @types, and the project's tsc and the IDE's type service need them (D-034, D-230)",
    retires: "React shipping its own types, or the in-IDE compiler injecting them",
  },
  {
    name: "marked",
    examples: ["docs-app"],
    why: "SPEC v1.39 keeps the Markdown/MDX pipeline example-local",
    retires: "a SPEC change promoting the pipeline into a framework package",
  },
  {
    name: "@mdx-js/mdx",
    examples: ["docs-app"],
    why: "SPEC v1.39 keeps the Markdown/MDX pipeline example-local",
    retires: "a SPEC change promoting the pipeline into a framework package",
  },
];

// Entries a generated manifest adds on its own — a VM-only binding, or a package Nitro does
// not vendor. They are listed separately so the guard accepts them in a manifest and still
// fails the same name in an example: an example never declares what only the IDE injects.
export const GENERATED_MANIFEST_ENTRIES: readonly DependencyException[] = [
  {
    name: "picomatch",
    examples: [],
    why: "nitro's builder __require()s it at run time and nitro does not vendor it (D-024)",
    retires: "a nitro release that vendors it, or a Facilis-owned build step",
  },
  {
    name: "@vercel/queue",
    examples: [],
    why: "the Vercel Queues preset loads it lazily and nitro does not vendor it (D-024)",
    retires: "a nitro release that vendors it, or a Facilis-owned build step",
  },
  {
    name: "rolldown",
    examples: [],
    why: "the bundler Vite 8 runs in the WebContainer",
    retires: "the bundler arriving as a Vite dependency instead of a project pin",
  },
  {
    name: "@rolldown/binding-wasm32-wasi",
    examples: [],
    why: "the VM reports process.arch wasm32 and the binding is EBADPLATFORM on the host (DEV.md §6.1)",
    retires: "a Vite release that resolves the wasm binding itself",
  },
  {
    name: "@tailwindcss/oxide-wasm32-wasi",
    examples: [],
    why: "the Tailwind engine's wasm32 binding, versioned from the framework manifests (D-090, D-20261213 §6)",
    retires: "a Tailwind release that resolves the wasm binding itself",
  },
];

/** An entry to check, and where it was found ("dependencies", or a source file path). */
export interface SurfaceEntry {
  readonly name: string;
  readonly where: string;
}

/** The package a bare specifier names, or null for a relative path, an alias or a builtin. */
export function barePackageName(specifier: string): string | null {
  if (
    specifier === "" ||
    specifier.startsWith(".") ||
    specifier.startsWith("/") ||
    specifier.startsWith("~") ||
    specifier.startsWith("@/") ||
    specifier.startsWith("node:")
  ) {
    return null;
  }
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) {
    return parts.length >= 2 ? parts[0] + "/" + parts[1] : specifier;
  }
  return parts[0];
}

// A from-clause, anchored at a statement boundary so a comment or a string mentioning an
// import is not read as one; `import.meta.glob` has no space after "import" and is skipped.
const FROM_CLAUSE =
  /(?:^|[;{}()\n])\s*(?:import|export)\s+(?:[^"'`;=]*?\bfrom\s+)?["']([^"'\n]+)["']/g;
const CALLED_CLAUSE = /\b(?:import|require)\s*\(\s*["']([^"'\n]+)["']\s*\)/g;

/** Every bare specifier a module imports, from static, re-export, dynamic and require forms. */
export function bareImports(source: string): string[] {
  const specifiers = new Set<string>();
  for (const pattern of [FROM_CLAUSE, CALLED_CLAUSE]) {
    for (const match of source.matchAll(pattern)) {
      const name = barePackageName(match[1]);
      if (name !== null) specifiers.add(match[1]);
    }
  }
  return [...specifiers];
}

/** The entries a manifest declares, dependencies and devDependencies alike. */
export function declaredEntries(manifest: {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
}): SurfaceEntry[] {
  const entries: SurfaceEntry[] = [];
  for (const field of ["dependencies", "devDependencies"] as const) {
    for (const name of Object.keys(manifest[field] ?? {})) entries.push({ name, where: field });
  }
  return entries;
}

/**
 * Whether one entry is on the surface for this example.
 *
 * @param generated accepts the entries only a generated manifest adds (the IDE's own).
 */
export function isSurfaceEntry(name: string, example: string, generated = false): boolean {
  if (name.startsWith(FRAMEWORK_SCOPE) || SURFACE_PACKAGES.includes(name)) return true;
  const pools = generated
    ? [EXAMPLE_DEPENDENCY_EXCEPTIONS, GENERATED_MANIFEST_ENTRIES]
    : [EXAMPLE_DEPENDENCY_EXCEPTIONS];
  return pools.some((pool) => pool.some((entry) => entry.name === name && covers(entry, example)));
}

function covers(entry: DependencyException, example: string): boolean {
  return entry.examples.length === 0 || entry.examples.includes(example);
}

// The reason a violation names: a scoped exception that does not cover this example, an
// IDE-injected entry in an example, or a library that never reached the decision.
function explanation(name: string, example: string, generated: boolean): string {
  const scoped = [...EXAMPLE_DEPENDENCY_EXCEPTIONS, ...GENERATED_MANIFEST_ENTRIES].find(
    (entry) => entry.name === name,
  );
  if (scoped !== undefined) {
    if (!covers(scoped, example)) {
      return `the ${scoped.examples.join("/")}-only exception (${scoped.why}; retired by ${scoped.retires}) does not cover this example`;
    }
    if (!generated && GENERATED_MANIFEST_ENTRIES.includes(scoped)) {
      return `the IDE adds it to a generated manifest (${scoped.why}); an example never declares it`;
    }
  }
  return `not on the example dependency surface — a third-party library is owned by a Facilis package and reached through its entry point or subpath, or the decision gains an entry`;
}

/** One violation, always naming the decision so the fix lands in the right file. */
function violation(subject: string, reason: string): string {
  return `${subject}: ${reason}. ${EXAMPLE_DEPENDENCY_DECISION} §1`;
}

/**
 * The entries that break the surface, as ready-to-read messages (empty means clean).
 *
 * @param generated check a generated manifest instead of an example's package.json.
 */
export function surfaceViolations(
  example: string,
  entries: readonly SurfaceEntry[],
  generated = false,
): string[] {
  return entries
    .filter((entry) => !isSurfaceEntry(entry.name, example, generated))
    .map((entry) =>
      violation(
        `${example} ${entry.where} "${entry.name}"`,
        explanation(entry.name, example, generated),
      ),
    );
}

/** The bare imports of an example's sources that break the surface (empty means clean). */
export function importViolations(
  example: string,
  files: Readonly<Record<string, string>>,
): string[] {
  const violations: string[] = [];
  for (const [path, source] of Object.entries(files)) {
    for (const specifier of bareImports(source)) {
      const name = barePackageName(specifier);
      if (name === null || isSurfaceEntry(name, example)) continue;
      violations.push(
        violation(`${example}/${path} imports "${specifier}"`, explanation(name, example, false)),
      );
    }
  }
  return violations;
}
