/**
 * The project layout contract: every path the framework discovers by convention.
 *
 * The analyzer, the Nitro module and runtime, the AI tooling and the browser IDE all read the
 * same project tree, and each used to restate these strings until they drifted (the analyzer
 * read all of `db/**` while the runtime read a single entry file). This module is the one
 * declaration (D-20261213).
 *
 * Dependency-free and free of Node builtins: the analyzer worker imports it unchanged. Some
 * consumers run over a project that is rooted inside a larger file map (the IDE's snapshot),
 * so every directory is project-relative and `projectPathIn` adds the root when there is one.
 *
 * Directories are POSIX paths that end with "/"; entry files do not.
 */

/** The framework-owned server root (D-034): a fixed convention, not a user setting. */
const SERVER_ROOT = "server/";

/**
 * Route directories in discovery order. The file router derives method and path from the file
 * name (SPEC §4.2), so a route outside these trees is never mounted (D-226).
 */
const ROUTE_DIRS = ["server/routes/", "server/api/"] as const;

/** Non-route server surfaces (D-226): declared files that extend the request pipeline. */
const SERVER_SURFACES = [
  { directory: "server/plugins/", kind: "plugin" },
  { directory: "server/middleware/", kind: "middleware" },
  { directory: "server/modules/", kind: "module" },
  { directory: "server/tasks/", kind: "task" },
] as const;

/** The client tree and the component directories the screen facts read (SPEC §11). */
const CLIENT = {
  tree: "src/",
  pages: "src/pages/",
  appFile: "src/app.tsx",
  layouts: "src/layouts/",
  components: "src/components/",
  componentsUi: "src/components/ui/",
} as const;

/**
 * The one layout contract. A consumer reads a single field from here instead of writing the
 * literal, so a moved surface changes in this module and everywhere at once.
 */
export const PROJECT_LAYOUT = {
  server: { root: SERVER_ROOT },
  routes: { dirs: ROUTE_DIRS },
  surfaces: SERVER_SURFACES,
  schema: {
    tree: "db/",
    /**
     * The runtime entry, in resolution order: the single-file form first, then the folder form
     * the project's `~` alias resolves too (#350). A move between the two keeps working.
     */
    entries: ["db/schema.ts", "db/schema/index.ts"],
    /** `entries[0]`: the conventional file form, the path diagnostics and the AI tools name. */
    entry: "db/schema.ts",
  },
  views: {
    dir: "db/views/",
    entry: "db/views.ts",
  },
  locales: {
    dir: "locales/",
  },
  jobs: {
    dir: "server/jobs/",
  },
  workflows: {
    dir: "server/workflows/",
  },
  client: CLIENT,
  config: {
    file: "facilis.config.ts",
    vite: "vite.config.ts",
  },
} as const;

/**
 * A project-relative path inside its root. An empty root means the file map already starts at
 * the project, so the path is returned unchanged; otherwise the root gets a single "/".
 */
export function projectPathIn(root: string, relativePath: string): string {
  if (root.length === 0) return relativePath;
  return root.replace(/\/+$/, "") + "/" + relativePath;
}

/**
 * The route directory that owns a project-relative file, in discovery order, or undefined when
 * the file is not routed. The caller slices the returned prefix off to get the route path.
 */
export function routeDirectoryOf(relativePath: string): string | undefined {
  return ROUTE_DIRS.find((directory) => relativePath.startsWith(directory));
}

/**
 * The project-relative form of a path that may carry the map's root prefix. Consumers that work
 * on a file map rooted inside a larger snapshot (the IDE) need this before a layout predicate.
 */
export function projectRelative(root: string, path: string): string {
  if (root.length === 0) return path;
  const prefix = root.replace(/\/+$/, "") + "/";
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/**
 * The schema entry a tree actually declares, in resolution order (#350). `has` answers "does
 * this project-relative path exist" for the caller's view of the tree: a file map for the
 * analyzer and the IDE, the filesystem for the Nitro module and the revision walk. One function,
 * so "what is the schema" cannot drift between the surfaces that must agree.
 */
export function resolveSchemaEntry(has: (relativePath: string) => boolean): string | undefined {
  return PROJECT_LAYOUT.schema.entries.find((entry) => has(entry));
}

/** Schema declarations live under `db/`; the table set spans the whole tree, not one entry. */
export function isSchemaDeclarationPath(relativePath: string): boolean {
  return relativePath.startsWith(PROJECT_LAYOUT.schema.tree);
}

/**
 * `db/views.ts` or any `.ts` under `db/views/` at any depth, excluding colocated tests
 * (SPEC §11.2, D-157). The analyzer and the generated views module share this predicate, so a
 * view is either discovered by both or by neither (#350).
 */
export function isViewDeclarationPath(relativePath: string): boolean {
  if (!relativePath.endsWith(".ts") || relativePath.endsWith(".test.ts")) return false;
  return (
    relativePath === PROJECT_LAYOUT.views.entry || relativePath.startsWith(PROJECT_LAYOUT.views.dir)
  );
}

/** A directory without its trailing "/": the form a tsconfig `include` and a file key use. */
export function directoryName(directory: string): string {
  return directory.replace(/\/+$/, "");
}

/** The view declaration files of a tree, path-sorted (`db/views.ts` sorts first). */
export function viewDeclarationPaths(relativePaths: Iterable<string>): string[] {
  return [...new Set(relativePaths)]
    .filter((relativePath) => isViewDeclarationPath(relativePath))
    .toSorted((left, right) => left.localeCompare(right));
}
