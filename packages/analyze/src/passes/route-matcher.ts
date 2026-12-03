/**
 * Route-template matching for client call paths (§3.4 of the AST DSL contract), split from
 * path-expression.ts so both files stay under the 300-line source limit. Pure string work: a
 * literal path must match every segment, a static prefix may stop at a dynamic tail.
 */

import type { HttpMethod, RouteFact } from "../types.ts";
import { routeFactId } from "./route-location.ts";

function pathSegments(path: string): string[] {
  const base = path.split("?")[0] ?? "";
  return (base.split("#")[0] ?? "").split("/").filter(Boolean);
}

function isDynamicSegment(segment: string): boolean {
  return segment.startsWith("{") && segment.endsWith("}");
}

function templateMatches(template: readonly string[], segments: readonly string[]): boolean {
  let index = 0;
  for (; index < template.length; index += 1) {
    const templateSegment = template[index] ?? "";
    if (templateSegment.startsWith("{*")) return segments.length > index;
    if (isDynamicSegment(templateSegment)) {
      if (index >= segments.length) return false;
      continue;
    }
    if (segments[index] !== templateSegment) return false;
  }
  return segments.length === index;
}

function prefixMatches(
  template: readonly string[],
  prefixSegments: readonly string[],
  trailingSlash: boolean,
): boolean {
  for (const [index, prefixSegment] of prefixSegments.entries()) {
    const templateSegment = template[index];
    if (templateSegment === undefined) return false;
    if (templateSegment.startsWith("{*")) return false;
    if (isDynamicSegment(templateSegment)) continue;
    if (templateSegment !== prefixSegment) return false;
  }
  const rest = template.slice(prefixSegments.length);
  // A trailing slash means at least one more (dynamic) segment at the call site.
  if (trailingSlash && rest.length === 0) return false;
  return rest.every((segment) => isDynamicSegment(segment));
}

function routeMatches(
  routePath: string,
  path: string | null,
  staticPrefix: string | null,
): boolean {
  const template = pathSegments(routePath);
  if (path !== null) return templateMatches(template, pathSegments(path));
  if (staticPrefix === null) return false;
  return prefixMatches(template, pathSegments(staticPrefix), staticPrefix.endsWith("/"));
}

/** Route ids whose template can produce the call path for the given method. */
export function matchRouteIds(
  routes: readonly RouteFact[],
  path: string | null,
  staticPrefix: string | null,
  method: HttpMethod,
): string[] {
  if (path === null && staticPrefix === null) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const route of routes) {
    if (route.method !== "ALL" && route.method !== method) continue;
    if (!routeMatches(route.path, path, staticPrefix)) continue;
    const id = routeFactId(route);
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}
