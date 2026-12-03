import { describe, expect, it } from "vitest";

import { analyzeProject } from "./analyze.ts";
import { createOxcParser } from "./node.ts";
import { loadFixtureProject } from "../test-fixtures/load.ts";

function analyzeFixture() {
  // The fixture project's src/lib/api.ts is its transport, so it is configured explicitly:
  // AnalyzeInput.transport has no default anymore (#251), and the call sites keep their facts.
  return analyzeProject({
    files: loadFixtureProject(),
    parser: createOxcParser(),
    transport: { module: "src/lib/api.ts", exportName: "api" },
  });
}

describe("analyzeProject (fixture)", () => {
  it("assembles the fact model end to end", () => {
    const analysis = analyzeFixture();
    expect(analysis.revision).toHaveLength(8);
    expect(analysis.config.parsed).toBe(true);
    expect(analysis.routes).toHaveLength(4);
    expect(analysis.tables.map((table) => table.name)).toEqual([
      "projects",
      "todos",
      "users",
      "sessions",
    ]);
    expect(analysis.relations).toHaveLength(2);
    expect(analysis.views).toEqual([]);
    expect(analysis.jobs).toEqual([]);
    expect(analysis.workflowTables).toEqual([]);
    expect(analysis.pages.filter((page) => page.calls.length > 0)).toHaveLength(3);
  });

  it("keeps invalid routes and unreadable client calls visible", () => {
    const analysis = analyzeFixture();
    const unsafe = analysis.routes.find((route) => route.path === "/api/unsafe");
    expect(unsafe?.wrapper).toBe("invalid");
    // D-157: the fixture routes declare `todos` but never query it, so each one is an
    // explicit "declared and unused" warning; the invalid wrapper remains an error.
    expect(analysis.diagnostics.map((entry) => entry.code).toSorted()).toEqual([
      // D-218: the fixture's three non-literal t() calls are visible and warn.
      "i18n-dynamic-key",
      "i18n-dynamic-key",
      "i18n-dynamic-key",
      "route-table-unused",
      "route-table-unused",
      "route-table-unused",
      "route-wrapper",
      // D-224: the fixture config declares no runtime section, so the always-on requirements
      // (databaseMode, logLevel, storageDriver) are reported as missing. The fixture is not a
      // deployment.
      "runtime-key-missing",
      "runtime-key-missing",
      "runtime-key-missing",
    ]);
  });

  it("builds the single project graph from the facts", () => {
    const analysis = analyzeFixture();
    const nodeKinds = analysis.graph.nodes.map((node) => node.kind);
    expect(nodeKinds.filter((kind) => kind === "table")).toHaveLength(4);
    expect(nodeKinds.filter((kind) => kind === "route")).toHaveLength(4);
    expect(nodeKinds.filter((kind) => kind === "page")).toHaveLength(2);
    expect(new Set(analysis.graph.edges.map((edge) => edge.kind))).toEqual(
      new Set(["fk", "relation", "route-table", "page-route"]),
    );
  });
});
