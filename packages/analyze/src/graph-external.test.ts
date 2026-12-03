import { describe, expect, it } from "vitest";

import { buildProjectGraph, type GraphInput } from "./graph.ts";
import { externalId, pageId } from "./graph-ids.ts";
import type { ExternalCallFact, PageFact } from "./types.ts";

function page(path: string, externalCalls: readonly ExternalCallFact[]): PageFact {
  return {
    path,
    kind: "page",
    calls: [],
    externalCalls,
    source: { file: path, line: 1 },
    unknown: [],
  };
}

function external(origin: string, method: ExternalCallFact["method"] = "GET"): ExternalCallFact {
  return {
    origin,
    method,
    expression: '"' + origin + '/x"',
    source: { file: "src/pages/todos.tsx", line: 1 },
  };
}

function input(pages: readonly PageFact[]): GraphInput {
  return { routes: [], tables: [], relations: [], views: [], pages };
}

describe("external call graph facts", () => {
  it("adds one node per origin with a page-external edge from the page", () => {
    const graph = buildProjectGraph(
      input([
        page("src/pages/todos.tsx", [external("https://api.example.com")]),
        page("src/pages/home.tsx", [external("https://api.example.com")]),
      ]),
    );
    const origin = "https://api.example.com";
    expect(graph.nodes).toEqual([
      {
        id: externalId(origin),
        kind: "external",
        label: origin,
        sourceFile: null,
        data: { kind: "external", origin, unknown: false },
      },
      expect.objectContaining({ id: pageId("src/pages/home.tsx"), kind: "page" }),
      expect.objectContaining({ id: pageId("src/pages/todos.tsx"), kind: "page" }),
    ]);
    expect(graph.edges).toEqual([
      {
        id: "page-external:src/pages/home.tsx:" + origin,
        kind: "page-external",
        source: pageId("src/pages/home.tsx"),
        target: externalId(origin),
        label: origin,
      },
      {
        id: "page-external:src/pages/todos.tsx:" + origin,
        kind: "page-external",
        source: pageId("src/pages/todos.tsx"),
        target: externalId(origin),
        label: origin,
      },
    ]);
  });

  it("keeps a protocol-relative origin as written and adds no page→route edge", () => {
    const graph = buildProjectGraph(
      input([page("src/pages/todos.tsx", [external("//cdn.example.com", "POST")])]),
    );
    expect(graph.nodes.map((node) => node.id)).toContain(externalId("//cdn.example.com"));
    expect(graph.edges.map((edge) => edge.kind)).toEqual(["page-external"]);
    expect(graph.edges[0]?.label).toBe("//cdn.example.com");
  });

  it("is deterministic and sorted across runs", () => {
    const pages = [
      page("src/pages/b.tsx", [
        external("https://z.example.com"),
        external("https://a.example.com"),
      ]),
      page("src/pages/a.tsx", [external("//cdn.example.com")]),
    ];
    const first = buildProjectGraph(input(pages));
    const second = buildProjectGraph(input(pages));
    expect(first).toEqual(second);
    expect(first.nodes.map((node) => node.id)).toEqual(
      first.nodes.map((node) => node.id).toSorted((left, right) => left.localeCompare(right)),
    );
    expect(first.edges.map((edge) => edge.id)).toEqual(
      first.edges.map((edge) => edge.id).toSorted((left, right) => left.localeCompare(right)),
    );
  });
});
