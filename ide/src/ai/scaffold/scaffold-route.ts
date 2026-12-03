// The route scaffold's URL → file mapping and its guards (issue #264, SPEC §4.2).
//
// A path is accepted only when the Nitro file router can express it and the framework does not
// own it: the reserved list is the analyzer's own (D-215), so the scaffold cannot accept a path
// the validator would then refuse as a shadowed framework route.

import { reservedRoutePathOf } from "@facilis.dev/analyze";
import type { TableFact } from "@facilis.dev/ai";

import {
  refused,
  SCAFFOLD_METHODS,
  type RouteTarget,
  type ScaffoldAttempt,
  type ScaffoldMethod,
} from "./scaffold-types";
import { renderRoute } from "./scaffold-route-content";

export { SCAFFOLD_METHODS };
export type { RouteTarget, ScaffoldMethod };

/** The API root every project route lives under (SPEC §4.2). */
const ROUTE_ROOT = "/api";

const SEGMENT = /^[a-z0-9][a-z0-9-]*$/;
const COLON_PARAM = /^:([A-Za-z][A-Za-z0-9_]*)$/;
const BRACKET_PARAM = /^\[([A-Za-z][A-Za-z0-9_]*)\]$/;

function paramName(segment: string): string | null {
  return COLON_PARAM.exec(segment)?.[1] ?? BRACKET_PARAM.exec(segment)?.[1] ?? null;
}

/** The router's file for one URL path, or the reason the URL is outside its conventions. */
export function routeTarget(path: string, method: ScaffoldMethod): ScaffoldAttempt<RouteTarget> {
  const trimmed = path.trim();
  if (trimmed.length === 0) return refused("invalid-path", "path is required, e.g. /api/todos");
  if (!trimmed.startsWith("/"))
    return refused("invalid-path", 'path must start with "/", e.g. /api/todos');
  if (/[?#\\\s%]/.test(trimmed)) {
    return refused(
      "invalid-path",
      "path must be a plain URL path: no query, hash, escape or whitespace.",
    );
  }
  if (trimmed.endsWith("/") || trimmed.includes("//")) {
    return refused("invalid-path", "path must not end with a slash or contain an empty segment.");
  }
  const segments = trimmed.slice(1).split("/");
  if (segments[0] !== ROUTE_ROOT.slice(1)) {
    return refused("invalid-path", 'every project route lives under "/api" (SPEC §4.2).');
  }
  if (segments.length < 2) return refused("invalid-path", 'path needs a resource after "/api".');
  const rest = segments.slice(1);
  const params: string[] = [];
  const files: string[] = [];
  for (const segment of rest) {
    const name = paramName(segment);
    if (name !== null) {
      if (params.includes(name))
        return refused("invalid-path", 'duplicate path parameter "' + name + '".');
      if (params.length > 0) {
        return refused(
          "invalid-path",
          "a route takes at most one path parameter; split it into two routes.",
        );
      }
      params.push(name);
      files.push("[" + name + "]");
      continue;
    }
    if (!SEGMENT.test(segment)) {
      return refused(
        "invalid-path",
        '"' + segment + '" is not a kebab-case path segment (lowercase letters, digits, dashes).',
      );
    }
    files.push(segment);
  }
  const routePath =
    ROUTE_ROOT +
    "/" +
    rest
      .map((segment) => {
        const name = paramName(segment);
        return name === null ? segment : ":" + name;
      })
      .join("/");
  const reserved = reservedRoutePathOf(routePath);
  if (reserved !== undefined) {
    return refused(
      "reserved-path",
      '"' + routePath + '" is framework-owned: ' + reserved.why + ".",
    );
  }
  const collection = paramName(rest[rest.length - 1] ?? "") === null;
  if (!collection && method === "POST") {
    return refused("unsupported-method", "POST targets the collection: use /api/<resource>.");
  }
  if (collection && (method === "PATCH" || method === "DELETE")) {
    return refused("unsupported-method", method + " targets one record: use /api/<resource>/:id.");
  }
  const ext = "." + method.toLowerCase() + ".ts";
  const filePath = collection
    ? ["server", "routes", "api", ...files, "index" + ext].join("/")
    : ["server", "routes", "api", ...files.slice(0, -1), files[files.length - 1] + ext]
        .filter((part) => part.length > 0)
        .join("/");
  return { ok: true, value: { filePath, routePath, params, collection } };
}

export interface RoutePlan {
  readonly filePath: string;
  readonly routePath: string;
  readonly content: string;
  readonly dbTables: readonly string[];
}

const DESCRIPTION: Readonly<Record<ScaffoldMethod, (table: string, item: boolean) => string>> = {
  GET: (table, item) =>
    item
      ? "One row of " + table + " by id, visible to the current user (RLS-scoped)."
      : "List rows of " + table + " visible to the current user (RLS-scoped).",
  POST: (table) => "Create one row of " + table + " for the current user.",
  PATCH: (table) =>
    "Update one row of " + table + " by id (RLS prevents touching other users' rows).",
  DELETE: (table) => "Delete one row of " + table + " by id.",
};

/** The skeleton for one target: the whole plan is facts-in, source-out (no I/O). */
export function planRoute(input: {
  readonly method: ScaffoldMethod;
  readonly path: string;
  readonly table: TableFact;
  readonly permission: readonly string[];
}): ScaffoldAttempt<RoutePlan> {
  const target = routeTarget(input.path, input.method);
  if (!target.ok) return target;
  const description = DESCRIPTION[input.method](input.table.name, !target.value.collection);
  const rendered = renderRoute({
    method: input.method,
    target: target.value,
    table: input.table,
    permission: input.permission,
    description,
  });
  if (!rendered.ok) return rendered;
  return {
    ok: true,
    value: {
      filePath: target.value.filePath,
      routePath: target.value.routePath,
      content: rendered.value,
      dbTables: [input.table.name],
    },
  };
}
