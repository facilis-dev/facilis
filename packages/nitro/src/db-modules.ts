/**
 * The two generated database modules of a project: `#facilis/db-schema` and `#facilis/db-views`.
 *
 * Both answer "which files declare the database" and must give the same answer as the analyzer,
 * or analysis and boot disagree about the schema a project has (#350): a moved schema used to
 * mount an empty one silently, and a view under `db/views/reports/` was analyzed but never
 * created. The discovery rules live in `@facilis.dev/analyze/layout`; this module only applies
 * them to the filesystem and renders the imports.
 */

import { existsSync, readdirSync, readFileSync, type Dirent } from "node:fs";
import { join } from "node:path";
import {
  PROJECT_LAYOUT,
  isViewDeclarationPath,
  resolveSchemaEntry,
  viewDeclarationPaths,
} from "@facilis.dev/analyze/layout";

/** The table builder of the schema DSL (`pgTable(...)`, drizzle-orm/pg-core). */
const TABLE_DECLARATION = /\bpgTable\s*\(/;

/**
 * Every `.ts` module under a project-relative directory, recursively and depth-first sorted, as
 * project-relative POSIX paths. A missing directory is an empty list: a project that does not use
 * the surface is valid.
 */
export function collectProjectModules(rootDir: string, relativeDir: string): string[] {
  return walk(join(rootDir, relativeDir), relativeDir.replace(/\/+$/, ""));
}

function walk(directory: string, relativeDir: string): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const entry of entries.toSorted((left, right) => left.name.localeCompare(right.name))) {
    const relative = relativeDir.length === 0 ? entry.name : relativeDir + "/" + entry.name;
    if (entry.isDirectory()) files.push(...walk(join(directory, entry.name), relative));
    else if (entry.isFile() && entry.name.endsWith(".ts")) files.push(relative);
  }
  return files;
}

/** The schema entry the runtime imports: `db/schema.ts`, else `db/schema/index.ts` (#350). */
export function discoverSchemaEntry(rootDir: string): string | undefined {
  return resolveSchemaEntry((relativePath) => existsSync(join(rootDir, relativePath)));
}

/** The view declaration files the runtime imports, in one path-sorted list (#350). */
export function discoverViewFiles(rootDir: string): string[] {
  const candidates = collectProjectModules(rootDir, PROJECT_LAYOUT.views.dir).filter(
    (relativePath) => isViewDeclarationPath(relativePath),
  );
  if (existsSync(join(rootDir, PROJECT_LAYOUT.views.entry))) {
    candidates.push(PROJECT_LAYOUT.views.entry);
  }
  return viewDeclarationPaths(candidates);
}

/**
 * `db/**` modules that declare tables with the DSL. Only asked when no schema entry resolves: a
 * project with tables but no importable entry is the silent-empty-schema case that must fail.
 */
function tableDeclaringFiles(rootDir: string): string[] {
  return collectProjectModules(rootDir, PROJECT_LAYOUT.schema.tree).filter((relativePath) => {
    if (relativePath.endsWith(".test.ts")) return false;
    try {
      return TABLE_DECLARATION.test(readFileSync(join(rootDir, relativePath), "utf8"));
    } catch {
      return false;
    }
  });
}

/**
 * The schema module imports the resolved entry, so a project that spreads its schema over a
 * folder (`db/schema/index.ts`) mounts the same tables as the file form. When `db/**` declares
 * tables and neither entry resolves, this throws instead of rendering `export default {}`: an
 * empty schema means no table is ever created and the reconcile runs against nothing, which is a
 * diagnostic the project must see, not a silently degraded boot.
 */
export function renderDbSchemaModule(rootDir: string): string {
  const entry = discoverSchemaEntry(rootDir);
  if (entry !== undefined) {
    return `import * as schema from ${JSON.stringify(join(rootDir, entry))};\nexport default schema;`;
  }
  const declaring = tableDeclaringFiles(rootDir);
  const first = declaring[0];
  if (first !== undefined) {
    throw new Error(
      "[facilis] project " +
        rootDir +
        " declares tables under " +
        PROJECT_LAYOUT.schema.tree +
        " (first: " +
        first +
        ') but no schema entry resolves: neither "' +
        PROJECT_LAYOUT.schema.entries.join('" nor "') +
        '" exists. An empty schema would be mounted and no table created; restore one of those entry files.',
    );
  }
  return "export default {};";
}

/**
 * Every view declaration as one namespace, so the runtime creates each view without importing the
 * project's module graph: `db/views.ts` plus every `.ts` module under `db/views/` at any depth,
 * colocated tests excluded.
 */
export function renderDbViewsModule(rootDir: string): string {
  const files = discoverViewFiles(rootDir);
  if (files.length === 0) return "export default [];";
  const imports = files.map(
    (file, index) => `import * as v${index} from ${JSON.stringify(join(rootDir, file))};`,
  );
  const list = files.map((_file, index) => `v${index}`).join(", ");
  return [...imports, `export default [${list}];`].join("\n");
}
