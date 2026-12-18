// Route facts derived from a project's file tree (SPEC §11.3, D-086).
//
// At a git ref the Studio cannot read a handler's `defineAuthorizedHandler` config, so the
// route's method and path come from Nitro's file-router names and nothing else. `permission`
// / `dbTables` / `dbColumns` stay undefined there ("unknown at this ref", never "none"); the
// working-copy lens fills them from the analyzer facts with mergeRouteMetadata().

import type { RouteFact } from "@facilis.dev/analyze";

import type { ReleaseRouteFact } from "./release-engine";

const ROUTE_FILE = /^server\/routes\/(.+)\.(?:ts|js)$/;
const LEAF = /^(.*)\.([^.]+)$/;
const METHODS = new Set(["get", "post", "put", "patch", "delete"]);
const PARAM = /^\[([^\]]+)\]$/;
const CATCH_ALL = /^\[\.\.\.([^\]]+)\]$/;

/** One fact per routable file, sorted by method + path so a diff is deterministic. */
export function routesFromFiles(files: readonly string[]): ReleaseRouteFact[] {
  const routes: ReleaseRouteFact[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const route = routeFromFile(file);
    if (route === null) continue;
    const key = routeKey(route);
    if (seen.has(key)) continue;
    seen.add(key);
    routes.push(route);
  }
  return routes.toSorted(compareRoutes);
}

function routeFromFile(file: string): ReleaseRouteFact | null {
  const relative = ROUTE_FILE.exec(file)?.[1];
  if (relative === undefined) return null;
  const segments = relative.split("/");
  const leaf = segments.pop();
  if (leaf === undefined) return null;
  const leafMatch = LEAF.exec(leaf);
  if (leafMatch === null) return null;
  const method = (leafMatch[2] ?? "").toLowerCase();
  if (!METHODS.has(method)) return null;
  return {
    method: method.toUpperCase(),
    path: routePath([...segments, leafMatch[1] ?? ""]),
    sourceFile: file,
  };
}

function routePath(segments: readonly string[]): string {
  const parts: string[] = [];
  for (const segment of segments) {
    if (segment.length === 0 || segment === "index") continue;
    const catchAll = CATCH_ALL.exec(segment);
    if (catchAll !== null) {
      parts.push(":" + catchAll[1] + "*");
      continue;
    }
    const param = PARAM.exec(segment);
    parts.push(param === null ? segment : ":" + param[1]);
  }
  return "/" + parts.join("/");
}

/**
 * Working-copy routes from the analyzer's facts: the declared permission, tables, columns
 * and raw-SQL flag travel with the route. Unknown fields are omitted, never guessed.
 */
export function releaseRoutesFromAnalysis(facts: readonly RouteFact[]): ReleaseRouteFact[] {
  return facts
    .map((fact) => ({
      method: fact.method,
      path: fact.path,
      sourceFile: fact.sourceFile,
      ...(fact.permission === null ? {} : { permission: fact.permission }),
      ...(fact.dbTables === null ? {} : { dbTables: fact.dbTables }),
      ...(fact.dbColumns === null ? {} : { dbColumns: fact.dbColumns }),
      ...(fact.rawSql === null ? {} : { rawSql: fact.rawSql }),
    }))
    .toSorted(compareRoutes);
}

/**
 * Union of the file-derived routes and the analyzer's metadata, keyed by method + path.
 * A route the facts know but no file matched is kept, so an API change is never hidden.
 */
export function mergeRouteMetadata(
  derived: readonly ReleaseRouteFact[],
  metadata: readonly ReleaseRouteFact[],
): ReleaseRouteFact[] {
  const byKey = new Map(metadata.map((route) => [routeKey(route), route]));
  const seen = new Set<string>();
  const merged: ReleaseRouteFact[] = [];
  for (const route of derived) {
    const key = routeKey(route);
    seen.add(key);
    const meta = byKey.get(key);
    merged.push(
      meta === undefined
        ? route
        : {
            ...route,
            ...(meta.sourceFile === undefined ? {} : { sourceFile: meta.sourceFile }),
            ...(meta.permission === undefined ? {} : { permission: meta.permission }),
            ...(meta.dbTables === undefined ? {} : { dbTables: meta.dbTables }),
            ...(meta.dbColumns === undefined ? {} : { dbColumns: meta.dbColumns }),
            ...(meta.rawSql === undefined ? {} : { rawSql: meta.rawSql }),
          },
    );
  }
  for (const route of metadata) {
    const key = routeKey(route);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(route);
  }
  return merged.toSorted(compareRoutes);
}

function routeKey(route: ReleaseRouteFact): string {
  return route.method.toUpperCase() + " " + route.path;
}

function compareRoutes(left: ReleaseRouteFact, right: ReleaseRouteFact): number {
  return routeKey(left).localeCompare(routeKey(right));
}
