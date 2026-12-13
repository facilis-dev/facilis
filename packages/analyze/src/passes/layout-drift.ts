/**
 * D-20261213 `layout-drift`: the project layout is a framework contract (layout.ts), so a tree
 * that moves must fail loudly instead of quietly producing fewer facts (#346, #349).
 *
 * Every reason code is an error, deliberately. A misplaced tree, an unresolved entry file and a
 * declared-but-empty set are all drift; only a surface the project does not use at all is silent.
 * Nothing here is downgraded to a warning: a warning is exactly how the vacuous D-157 pass on an
 * empty table set survived. False positives are avoided by making each declaration test precise
 * (the route wrapper, the filename grammar, the declared config sections), never by lowering the
 * severity.
 *
 * This module owns the server/schema checks and the orchestration; the client and config checks
 * live in `layout-drift-client.ts` so both stay under the 300-line limit.
 */

import { identifierName, type AstNode } from "../ast/node.ts";
import { walk } from "../ast/walk.ts";
import { error } from "../diagnostics.ts";
import { PROJECT_LAYOUT, projectPathIn, routeDirectoryOf } from "../layout.ts";
import type { ModuleGraph } from "../module-graph.ts";
import type { JobFact } from "../types-jobs.ts";
import type {
  ConfigFacts,
  Diagnostic,
  LocaleCatalogs,
  RouteFact,
  SourceRef,
  TableFact,
  ViewFact,
  WorkflowFact,
} from "../types.ts";
import {
  jobsUnresolved,
  localesUnresolved,
  pagesUnresolved,
  workflowsUnresolved,
} from "./layout-drift-client.ts";
import { LAYOUT_DRIFT } from "./layout-drift-codes.ts";
import { routeLocationFromFile } from "./route-location.ts";
import { resolveWrapperCall } from "./routes.ts";
import { relativePath, sortDiagnostics } from "./static-read.ts";

export { LAYOUT_DRIFT } from "./layout-drift-codes.ts";

export interface LayoutDriftInput {
  readonly graph: ModuleGraph;
  readonly config: ConfigFacts;
  readonly routes: readonly RouteFact[];
  readonly tables: readonly TableFact[];
  readonly views: readonly ViewFact[];
  readonly jobs: readonly JobFact[];
  readonly workflows: readonly WorkflowFact[];
  readonly locales: LocaleCatalogs;
}

function at(file: string): SourceRef {
  return { file, line: 1 };
}

/** Directories a route file may live in without being flagged; the rest is drift. */
function nonRouteServerDirs(): string[] {
  return [
    ...PROJECT_LAYOUT.routes.dirs,
    ...PROJECT_LAYOUT.surfaces.map((surface) => surface.directory),
    PROJECT_LAYOUT.jobs.dir,
    PROJECT_LAYOUT.workflows.dir,
  ];
}

/**
 * A route file outside the route directories. The declaration test is precise on purpose: the
 * file name must parse as a route (the file router's grammar) *and* the module must default-export
 * an authorized handler. A helper under `server/utils/` matches neither, a job exports
 * `defineJob`, and a misplaced route matches both — the D-226 allowlist refuses it at mount time
 * with a bare 404, so this diagnostic is the only explanation the project gets.
 */
function routeFilesOutsideRouteDirs(graph: ModuleGraph): Diagnostic[] {
  const declared = nonRouteServerDirs();
  const expected = PROJECT_LAYOUT.routes.dirs.join(" or ");
  const diagnostics: Diagnostic[] = [];
  for (const file of graph.files.values()) {
    const relative = relativePath(graph.root, file.path);
    if (!relative.startsWith(PROJECT_LAYOUT.server.root)) continue;
    if (routeDirectoryOf(relative) !== undefined) continue;
    if (relative.includes(".test.")) continue;
    if (declared.some((directory) => relative.startsWith(directory))) continue;
    const location = routeLocationFromFile(relative.slice(relative.lastIndexOf("/") + 1));
    if (location === undefined) continue;
    if (resolveWrapperCall(file) === null) continue;
    diagnostics.push(
      error(
        LAYOUT_DRIFT.routesOutsideRouteDirs,
        'route file "' +
          relative +
          '" (' +
          location.method +
          " " +
          location.path +
          ') sits outside ' +
          expected +
          ": the file router mounts only those directories (D-226), so the handler is never served. Move it under " +
          PROJECT_LAYOUT.routes.dirs[0] +
          ".",
        at(file.path),
      ),
    );
  }
  return diagnostics;
}

/** `db/**` declares the DSL but the runtime entry `db/schema.ts` does not resolve. */
function schemaUnresolved(
  graph: ModuleGraph,
  tables: readonly TableFact[],
  views: readonly ViewFact[],
): Diagnostic[] {
  if (tables.length === 0 && views.length === 0) return [];
  const entry = projectPathIn(graph.root, PROJECT_LAYOUT.schema.entry);
  if (graph.file(entry) !== undefined) return [];
  const first = tables[0]?.source ?? views[0]?.source ?? null;
  return [
    error(
      LAYOUT_DRIFT.schemaUnresolved,
      PROJECT_LAYOUT.schema.entry +
        " is the runtime schema entry and does not resolve, while " +
        PROJECT_LAYOUT.schema.tree +
        "** declares " +
        tables.length +
        " table(s) and " +
        views.length +
        " view(s) (first: " +
        (first === null ? "unknown" : '"' + first.file + ':' + first.line + '"') +
        "): Nitro mounts an empty schema. Restore the entry file at " +
        PROJECT_LAYOUT.schema.entry +
        ".",
      first,
    ),
  ];
}

/** A route or job declares `dbTables` while the discovered table set is empty (D-157). */
function tablesUnresolved(
  tables: readonly TableFact[],
  routes: readonly RouteFact[],
  jobs: readonly JobFact[],
): Diagnostic[] {
  if (tables.length > 0) return [];
  const declarations: { readonly ref: SourceRef; readonly names: readonly string[] }[] = [];
  for (const route of routes) {
    if ((route.dbTables?.length ?? 0) > 0) {
      declarations.push({ ref: route.source, names: route.dbTables ?? [] });
    }
  }
  for (const job of jobs) {
    if ((job.dbTables?.length ?? 0) > 0) {
      declarations.push({ ref: job.source, names: job.dbTables ?? [] });
    }
  }
  const first = declarations[0];
  if (first === undefined) return [];
  return [
    error(
      LAYOUT_DRIFT.tablesUnresolved,
      declarations.length +
        " declaration(s) name dbTables (first: \"" +
        first.names.join(", ") +
        '" in ' +
        first.ref.file +
        ") while the discovered table set is empty: " +
        PROJECT_LAYOUT.schema.entry +
        " resolves no table, so D-157 passes vacuously. Declare the schema under " +
        PROJECT_LAYOUT.schema.tree +
        ".",
      first.ref,
    ),
  ];
}

function defineViewCalls(program: AstNode): number {
  let count = 0;
  walk(program, (node) => {
    if (node.type !== "CallExpression") return;
    if (identifierName(node.callee) === "defineView") count += 1;
  });
  return count;
}

/** Declared views the runtime entry cannot see — and the reverse, a view only the runtime sees. */
function viewsUnresolved(graph: ModuleGraph, views: readonly ViewFact[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const dir = PROJECT_LAYOUT.views.dir;
  for (const view of views) {
    const relative = relativePath(graph.root, view.source.file);
    const remainder = relative.startsWith(dir) ? relative.slice(dir.length) : relative;
    if (!remainder.includes("/")) continue;
    diagnostics.push(
      error(
        LAYOUT_DRIFT.viewsUnresolved,
        'view "' +
          view.name +
          '" is declared in "' +
          relative +
          '", but the runtime imports only "' +
          dir +
          '*.ts" (one directory level) and "' +
          PROJECT_LAYOUT.views.entry +
          '": the view is never created. Move it to ' +
          dir +
          remainder.slice(remainder.lastIndexOf("/") + 1) +
          ".",
        view.source,
      ),
    );
  }
  const single = graph.file(projectPathIn(graph.root, PROJECT_LAYOUT.views.entry));
  if (single !== undefined) {
    const calls = defineViewCalls(single.program);
    if (calls > 0) {
      diagnostics.push(
        error(
          LAYOUT_DRIFT.viewsUnresolved,
          PROJECT_LAYOUT.views.entry +
            " declares " +
            calls +
            " view(s) with defineView(...), but the analyzer reads only " +
            dir +
            "**: those views are invisible to the dbTables check. Move each view to " +
            dir +
            "<name>.ts.",
          at(single.path),
        ),
      );
    }
  }
  return diagnostics;
}

/**
 * Every layout-drift diagnostic of the project. Absence is not drift: a surface the project does
 * not use (no `server/`, no schema declarations, no i18n/jobs/workflows section, no router) stays
 * silent, while a surface it does use produces an error naming the expected and observed paths.
 */
export function layoutDriftDiagnostics(input: LayoutDriftInput): Diagnostic[] {
  return sortDiagnostics([
    ...routeFilesOutsideRouteDirs(input.graph),
    ...schemaUnresolved(input.graph, input.tables, input.views),
    ...tablesUnresolved(input.tables, input.routes, input.jobs),
    ...viewsUnresolved(input.graph, input.views),
    ...localesUnresolved(input.config, input.locales),
    ...jobsUnresolved(input.config, input.routes, input.jobs),
    ...workflowsUnresolved(input.config, input.routes, input.workflows),
    ...pagesUnresolved(input.graph),
  ]);
}
