import { describe, expect, it } from "vitest";

import { createModuleGraph } from "../module-graph.ts";
import { createOxcParser } from "../node.ts";
import { buildConfigFacts, emptyConfigFacts } from "./config.ts";
import { buildRouteFacts } from "./routes.ts";
import { buildPageFacts, type TransportSpec } from "./clients.ts";
import { loadFixtureProject } from "../../test-fixtures/load.ts";

const CORE_IMPORT = 'import { defineAuthorizedHandler } from "@facilis.dev/core";\n';
const API_STUB =
  "export async function api(path: string, init: RequestInit = {}): Promise<unknown> {\n" +
  "  return fetch(path, init);\n}\n";
const EMPTY_ROUTE =
  CORE_IMPORT +
  "export default defineAuthorizedHandler({ permission: [], dbTables: [] }, async () => null);\n";
const TRANSPORT: TransportSpec = { module: "src/lib/api.ts", exportName: "api" };

function graphOf(files: Record<string, string>) {
  return createModuleGraph({ files: new Map(Object.entries(files)), parser: createOxcParser() });
}

function pagesOf(files: Record<string, string>, transport?: TransportSpec) {
  const graph = graphOf(files);
  const routes = buildRouteFacts(graph, emptyConfigFacts()).routes;
  return buildPageFacts(graph, routes, transport);
}

function fixturePages(transport?: TransportSpec) {
  const graph = createModuleGraph({ files: loadFixtureProject(), parser: createOxcParser() });
  const routes = buildRouteFacts(graph, buildConfigFacts(graph).facts).routes;
  return buildPageFacts(graph, routes, transport);
}

/** One page file plus the routes the call can match. */
function classified(body: string) {
  const { pages, diagnostics } = pagesOf(
    {
      "server/routes/api/todos/index.get.ts": EMPTY_ROUTE,
      "server/routes/api/todos/index.post.ts": EMPTY_ROUTE,
      "server/routes/api/todos/[id].get.ts": EMPTY_ROUTE,
      "src/pages/page.tsx": body,
    },
    undefined,
  );
  return { page: pages.find((item) => item.path === "src/pages/page.tsx"), diagnostics };
}

describe("buildPageFacts on the fixture project", () => {
  it("lists every src file including the transport module when no transport is configured", () => {
    const { pages } = fixturePages();
    expect(pages.map((page) => page.path + " " + page.kind)).toEqual([
      "src/components/todo-form.tsx component",
      "src/lib/api.ts lib",
      "src/lib/i18n.ts lib",
      "src/lib/todos.ts lib",
      "src/pages/todos.tsx page",
      "src/pages/unsafe.tsx page",
    ]);
  });

  it("excludes the configured transport module from the page facts", () => {
    const { pages } = fixturePages(TRANSPORT);
    expect(pages.map((page) => page.path)).toEqual([
      "src/components/todo-form.tsx",
      "src/lib/i18n.ts",
      "src/lib/todos.ts",
      "src/pages/todos.tsx",
      "src/pages/unsafe.tsx",
    ]);
  });

  it("reads a literal call with a static method", () => {
    const form = fixturePages(TRANSPORT).pages.find(
      (page) => page.path === "src/components/todo-form.tsx",
    );
    expect(form?.calls).toHaveLength(1);
    expect(form?.calls[0]).toMatchObject({
      expression: '"/api/todos"',
      kind: "literal",
      staticPrefix: "/api/todos",
      matchedRouteIds: ["route:POST /api/todos"],
      unknown: [],
    });
  });

  it("matches literal and dynamic-prefix calls against the route templates", () => {
    const page = fixturePages(TRANSPORT).pages.find((item) => item.path === "src/pages/todos.tsx");
    expect(page?.calls.map((call) => [call.kind, call.staticPrefix, call.matchedRouteIds])).toEqual(
      [
        ["literal", "/api/todos", ["route:GET /api/todos"]],
        ["builder", "/api/todos/", []],
        ["concat", "/api/todos/", []],
      ],
    );
    expect(page?.calls[1]?.expression).toBe("todoPath(id)");
  });

  it("records a bare fetch as an internal consumer, not a violation", () => {
    const { pages, diagnostics } = fixturePages(TRANSPORT);
    const page = pages.find((item) => item.path === "src/pages/unsafe.tsx");
    expect(page?.calls[0]?.matchedRouteIds).toEqual(["route:GET /api/todos"]);
    expect(page?.calls[0]?.unknown).toEqual([]);
    expect(page?.externalCalls).toEqual([]);
    expect(diagnostics).toEqual([]);
  });

  it("scans the transport module and warns on its dynamic fetch when no transport is given", () => {
    const { pages, diagnostics } = fixturePages();
    const api = pages.find((page) => page.path === "src/lib/api.ts");
    expect(api?.calls[0]?.kind).toBe("dynamic");
    expect(diagnostics.map((item) => item.code)).toEqual(["page-path-static"]);
    expect(diagnostics[0]?.source?.file).toBe("src/lib/api.ts");
  });
});

describe("buildPageFacts path handling", () => {
  it("warns when the API path is fully dynamic", () => {
    const { pages, diagnostics } = pagesOf(
      {
        "src/lib/api.ts": API_STUB,
        "src/pages/stuck.tsx":
          'import { api } from "../lib/api.ts";\n' +
          "export async function load(path: string): Promise<void> { await api(path); }",
      },
      TRANSPORT,
    );
    expect(pages[0]?.calls[0]?.kind).toBe("dynamic");
    expect(pages[0]?.calls[0]?.matchedRouteIds).toEqual([]);
    expect(diagnostics.map((item) => item.code)).toEqual(["page-path-static"]);
  });

  it("matches literal, concat and template calls by method and segments", () => {
    const templateCall = "export async function c(id: string): Promise<void> { await api(PATH); }";
    const page = pagesOf(
      {
        "src/lib/api.ts": API_STUB,
        "server/routes/api/todos/index.get.ts": EMPTY_ROUTE,
        "server/routes/api/todos/[id].get.ts": EMPTY_ROUTE,
        "src/pages/todos.tsx":
          'import { api } from "../lib/api.ts";\n' +
          'export async function a(): Promise<void> { await api("/api/todos"); }\n' +
          'export async function b(id: string): Promise<void> { await api("/api/todos/" + id); }\n' +
          templateCall.replace("PATH", "`/api/todos/${id}`"),
      },
      TRANSPORT,
    ).pages[0];
    expect(page?.calls.map((call) => call.kind)).toEqual(["literal", "concat", "template"]);
    expect(page?.calls.map((call) => call.matchedRouteIds)).toEqual([
      ["route:GET /api/todos"],
      ["route:GET /api/todos/{id}"],
      ["route:GET /api/todos/{id}"],
    ]);
  });

  it("follows aliased imports, namespace imports and a custom transport", () => {
    const pages = pagesOf(
      {
        "src/lib/client.ts":
          "export async function request(path: string): Promise<unknown> { return fetch(path); }\n",
        "server/routes/api/x.get.ts": EMPTY_ROUTE,
        "src/pages/a.tsx":
          'import { request as send } from "../lib/client.ts";\n' +
          'export async function f(): Promise<void> { await send("/api/x"); }',
        "src/pages/b.tsx":
          'import * as client from "../lib/client.ts";\n' +
          'export async function g(): Promise<void> { await client.request("/api/x"); }',
      },
      { module: "src/lib/client.ts", exportName: "request" },
    ).pages;
    expect(pages.map((page) => page.calls[0]?.matchedRouteIds)).toEqual([
      ["route:GET /api/x"],
      ["route:GET /api/x"],
    ]);
  });

  it("classifies a bare fetch next to a custom transport instead of flagging it", () => {
    const result = pagesOf(
      {
        "src/lib/client.ts":
          "export async function request(path: string): Promise<unknown> { return fetch(path); }\n",
        "server/routes/api/x.get.ts": EMPTY_ROUTE,
        "src/pages/a.tsx":
          'import { request } from "../lib/client.ts";\n' +
          'export async function f(): Promise<void> { await request("/api/x"); return fetch("/api/x"); }',
      },
      { module: "src/lib/client.ts", exportName: "request" },
    );
    expect(result.pages[0]?.calls.map((call) => call.matchedRouteIds)).toEqual([
      ["route:GET /api/x"],
      ["route:GET /api/x"],
    ]);
    expect(result.diagnostics).toEqual([]);
  });

  it("excludes test files and keeps other src files with an empty call list", () => {
    const { pages, diagnostics } = pagesOf({
      "src/pages/x.test.tsx":
        'export async function t(): Promise<unknown> { return fetch("/api/x"); }',
      "src/setup.ts": "export const ready = true;",
    });
    expect(pages.map((page) => page.path + " " + page.kind)).toEqual(["src/setup.ts other"]);
    expect(pages[0]?.calls).toEqual([]);
    expect(diagnostics).toEqual([]);
  });
});

describe("network target classification", () => {
  it("treats a root-relative literal as internal", () => {
    const { page, diagnostics } = classified(
      'export async function f(): Promise<unknown> { return fetch("/api/todos"); }',
    );
    expect(page?.calls[0]).toMatchObject({
      kind: "literal",
      staticPrefix: "/api/todos",
      matchedRouteIds: ["route:GET /api/todos"],
      unknown: [],
    });
    expect(page?.externalCalls).toEqual([]);
    expect(diagnostics).toEqual([]);
  });

  it("strips a preview base before matching the route", () => {
    const { page, diagnostics } = classified(
      'export async function f(): Promise<unknown> { return fetch("/preview/3000/api/todos"); }',
    );
    expect(page?.calls[0]?.matchedRouteIds).toEqual(["route:GET /api/todos"]);
    expect(page?.calls[0]?.staticPrefix).toBe("/api/todos");
    expect(diagnostics).toEqual([]);
  });

  it("treats appBasePath() and import.meta.env.BASE_URL as internal base prefixes", () => {
    const { page, diagnostics } = classified(
      "function appBasePath(): string { return '/preview/3000'; }\n" +
        "export async function a(): Promise<unknown> { return fetch(appBasePath() + '/api/todos'); }\n" +
        "export async function b(): Promise<unknown> { return fetch(import.meta.env.BASE_URL + '/api/todos'); }",
    );
    expect(page?.calls.map((call) => call.matchedRouteIds)).toEqual([
      ["route:GET /api/todos"],
      ["route:GET /api/todos"],
    ]);
    expect(page?.calls.map((call) => call.staticPrefix)).toEqual(["/api/todos", "/api/todos"]);
    expect(page?.externalCalls).toEqual([]);
    expect(diagnostics).toEqual([]);
  });

  it("keeps a template literal's static prefix internal and matches the dynamic tail", () => {
    const { page } = classified(
      "export async function f(id: string): Promise<unknown> { return fetch(`/api/todos/${id}`); }",
    );
    expect(page?.calls[0]).toMatchObject({
      kind: "template",
      staticPrefix: "/api/todos/",
      matchedRouteIds: ["route:GET /api/todos/{id}"],
    });
  });

  it("reads an inline new URL(literal, location.origin) as internal", () => {
    const { page, diagnostics } = classified(
      'export async function f(): Promise<unknown> { return fetch(new URL("/api/todos", location.origin)); }',
    );
    expect(page?.calls[0]).toMatchObject({
      kind: "literal",
      staticPrefix: "/api/todos",
      matchedRouteIds: ["route:GET /api/todos"],
    });
    expect(page?.externalCalls).toEqual([]);
    expect(diagnostics).toEqual([]);
  });

  it("gives a literal call its POST method", () => {
    const { page } = classified(
      'export async function f(): Promise<unknown> { return fetch("/api/todos", { method: "POST" }); }',
    );
    expect(page?.calls[0]?.matchedRouteIds).toEqual(["route:POST /api/todos"]);
  });

  it("records an absolute URL as an external call with no diagnostic", () => {
    const { page, diagnostics } = classified(
      'export async function f(): Promise<unknown> { return fetch("https://api.example.com/v1/x"); }',
    );
    expect(page?.calls).toEqual([]);
    expect(page?.externalCalls).toEqual([
      {
        origin: "https://api.example.com",
        method: "GET",
        expression: '"https://api.example.com/v1/x"',
        source: { file: "src/pages/page.tsx", line: 1 },
      },
    ]);
    expect(diagnostics).toEqual([]);
  });

  it("records a protocol-relative URL with its host as written", () => {
    const { page, diagnostics } = classified(
      'export async function f(): Promise<unknown> { return fetch("//cdn.example.com/x"); }',
    );
    expect(page?.externalCalls.map((call) => call.origin)).toEqual(["//cdn.example.com"]);
    expect(diagnostics).toEqual([]);
  });

  it("records a cross-origin literal with its method and no page→route edge", () => {
    const { page, diagnostics } = classified(
      'export async function f(): Promise<unknown> { return fetch("https://api.example.com:8443/v1/x", { method: "post" }); }',
    );
    expect(page?.calls).toEqual([]);
    expect(page?.externalCalls[0]).toMatchObject({
      origin: "https://api.example.com:8443",
      method: "POST",
    });
    expect(diagnostics).toEqual([]);
  });

  it("keeps a variable target dynamic with a page-path-static unknown", () => {
    const { page, diagnostics } = classified(
      "export async function f(url: string): Promise<unknown> { return fetch(url); }",
    );
    expect(page?.calls[0]?.kind).toBe("dynamic");
    expect(page?.calls[0]?.matchedRouteIds).toEqual([]);
    expect(page?.calls[0]?.unknown.map((item) => item.code)).toEqual(["page-path-static"]);
    expect(page?.externalCalls).toEqual([]);
    expect(diagnostics.map((item) => item.code)).toEqual(["page-path-static"]);
  });

  it("keeps a Request object dynamic", () => {
    const { page, diagnostics } = classified(
      'export async function f(): Promise<unknown> { return fetch(new Request("/api/todos")); }',
    );
    expect(page?.calls[0]?.kind).toBe("dynamic");
    expect(page?.calls[0]?.matchedRouteIds).toEqual([]);
    expect(page?.externalCalls).toEqual([]);
    expect(diagnostics.map((item) => item.code)).toEqual(["page-path-static"]);
  });

  it("keeps a URL object with a dynamic target dynamic", () => {
    const { page, diagnostics } = classified(
      "export async function f(path: string): Promise<unknown> { return fetch(new URL(path, location.origin)); }",
    );
    expect(page?.calls[0]?.kind).toBe("dynamic");
    expect(page?.externalCalls).toEqual([]);
    expect(diagnostics.map((item) => item.code)).toEqual(["page-path-static"]);
  });

  it("classifies axios, ky and got targets like fetch", () => {
    const { page, diagnostics } = classified(
      "export async function f(): Promise<unknown> {\n" +
        '  void axios("/api/todos");\n' +
        '  void ky.get("https://api.example.com/a");\n' +
        '  return got("//cdn.example.com/b");\n}',
    );
    expect(page?.calls.map((call) => call.matchedRouteIds)).toEqual([["route:GET /api/todos"]]);
    expect(page?.externalCalls.map((call) => call.origin)).toEqual([
      "https://api.example.com",
      "//cdn.example.com",
    ]);
    expect(diagnostics).toEqual([]);
  });
});
