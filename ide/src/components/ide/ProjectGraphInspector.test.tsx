// Static-render regression tests for the inspector layout: the close control is outside
// the scrolling body (a tall diagnosis must never push it off screen), the node facts come first,
// the review questions follow, and the rare feature-group correction is last.

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n, setLocale, t } from "@/i18n";
import type { ProjectGraphNode, ProjectGraphStats, ProjectGraphView } from "@/facilis/graph-model";
import { ProjectGraphInspector } from "./ProjectGraphInspector";

const node: ProjectGraphNode = {
  id: "table:todos",
  kind: "table",
  label: "todos",
  sourceFile: "db/schema.ts",
  position: { x: 0, y: 0 },
  matched: true,
  collapsed: false,
  data: {
    kind: "table",
    table: "todos",
    columns: [],
    rlsEnabled: true,
    framework: false,
    scope: null,
    policies: [],
    unknown: false,
  },
};

const stats: ProjectGraphStats = {
  pages: 0,
  routes: 0,
  tables: 1,
  views: 0,
  workflows: 0,
  edges: 0,
  hiddenEdges: 0,
  hiddenNodes: 0,
  matches: 1,
  unknownNodes: 0,
  pageLinks: 0,
  elevatedEdges: 0,
};

const view: ProjectGraphView = { nodes: [node], edges: [], stats };

function render(): string {
  return renderToStaticMarkup(
    <ProjectGraphInspector
      node={node}
      edges={[]}
      details={null}
      sources={new Map()}
      nodeLabel={() => null}
      onClose={vi.fn()}
      diagnosis={<p data-testid="test-diagnosis">diagnosis</p>}
      onOpenFileAt={vi.fn()}
      onOpenPreview={vi.fn()}
      onSelectNode={vi.fn()}
      view={view}
      diagnostics={[]}
      detailsMap={new Map()}
      onNavigateNode={vi.fn()}
      nodes={[node]}
      prerenderFacts={[]}
      graphEdges={[]}
      onTogglePrerender={async () => true}
      groups={{}}
      onSetGroup={vi.fn()}
    />,
  );
}

beforeEach(() => {
  initI18n();
  setLocale("en");
});

describe("ProjectGraphInspector", () => {
  it("keeps the close control outside the scrolling body, above the diagnosis", () => {
    const html = render();
    const close = html.indexOf('aria-label="' + t("projectGraph.closeDetails") + '"');
    const scroll = html.indexOf("overflow-auto");
    const diagnosis = html.indexOf('data-testid="test-diagnosis"');
    expect(close).toBeGreaterThan(-1);
    expect(scroll).toBeGreaterThan(close);
    expect(diagnosis).toBeGreaterThan(scroll);
  });

  it("renders only the inspector: the floating rich card is retired", () => {
    const html = render();
    expect(html).not.toContain("project-graph-rich-card");
    expect(html).not.toContain("Node rich card");
  });

  it("puts the questions under the node's own facts and the group correction last", () => {
    const html = render();
    const relations = html.indexOf(t("projectGraph.section.relations"));
    const answers = html.indexOf(t("projectGraph.surface.answers.title"));
    const group = html.indexOf('data-testid="project-graph-group-control"');
    expect(relations).toBeGreaterThan(-1);
    expect(answers).toBeGreaterThan(relations);
    expect(group).toBeGreaterThan(answers);
  });
});
