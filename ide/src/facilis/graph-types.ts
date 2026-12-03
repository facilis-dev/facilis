// The project-graph view types: the pure model's public shapes, split from graph-model.ts
// so both files stay under the 300-line source limit. No runtime behaviour lives here.

import type {
  ElevationFact,
  GraphEdgeKind,
  GraphNodeKind,
  HttpMethod,
  PageKind,
  PagePreview,
  ProjectGraph,
  RouteInputFact,
  WrapperState,
} from "@facilis.dev/analyze";
import type { GraphPosition } from "./graph-layout";

/** A per-edge curve offset from the automatic path, in flow coordinates. */
export interface GraphCurve {
  readonly x: number;
  readonly y: number;
}

/** A free-floating markdown annotation on the canvas (D-126). */
export interface GraphNote {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

export type ColumnMarker = "primaryKey" | "notNull" | "unique" | "default" | "unknown";

export interface GraphColumn {
  /** Drizzle property key (`dueDate`), the domain dbColumns uses. */
  readonly property: string;
  /** SQL column name (`due_date`). */
  readonly name: string;
  readonly type: string;
  readonly markers: readonly ColumnMarker[];
}

export interface GraphScope {
  readonly column: string;
  readonly kind: "tenant" | "owner";
}

export interface PageGraphData {
  readonly kind: "page";
  readonly pagePath: string;
  readonly pageKind: PageKind;
  readonly callCount: number;
  /** URL paths from the explicit route table. */
  readonly routePaths: readonly string[];
  /** Bounded static component structure for the inspector. */
  readonly preview: PagePreview | null;
}

export interface RouteGraphData {
  readonly kind: "route";
  readonly method: HttpMethod;
  readonly path: string;
  readonly permission: readonly string[];
  readonly wrapper: WrapperState;
  /** The wrapper config's one-sentence description, or null when absent (D-129). */
  readonly description: string | null;
  /** Presence of the handler's input schemas (body/form/query/params). */
  readonly input: RouteInputFact;
  /** Path parameters declared by the route template (`{id}` → `id`). */
  readonly pathParams: readonly string[];
  /** Tables and views the handler declares (D-157); empty when the config could not be read. */
  readonly dbTables: readonly string[];
  /** Audited elevation calls in the handler, for the card badge and tooltip. */
  readonly elevations: readonly ElevationFact[];
  readonly unknown: boolean;
}

export interface WorkflowStepGraphData {
  readonly index: number;
  readonly kind: "job" | "approval";
  /** Job name or approval title key; null when the definition could not be read. */
  readonly name: string | null;
  readonly permission: string | null;
  readonly onRejectStep: number | null;
}

export interface WorkflowGraphData {
  readonly kind: "workflow";
  readonly name: string;
  readonly steps: readonly WorkflowStepGraphData[];
  readonly unknown: boolean;
}

export interface TableGraphData {
  readonly kind: "table";
  readonly table: string;
  readonly columns: readonly GraphColumn[];
  readonly rlsEnabled: boolean;
  /** Declared by an installed @facilis.dev package and only re-exported by the project. */
  readonly framework: boolean;
  readonly scope: GraphScope | null;
  /** The declared policy set (D-177): the card names the permissive grants, not the tenant gate. */
  readonly policies: readonly { readonly name: string; readonly restrictive: boolean }[];
  readonly unknown: boolean;
}

/** A route that names this view in its `dbTables` (an incoming route-view edge). */
export interface UsedByRoute {
  readonly id: string;
  readonly label: string;
}

/** A declarative view declared with defineView under db/views (D-097/D-098, D-160). */
export interface ViewGraphData {
  readonly kind: "view";
  /** The view's SQL name: what a route declares in `dbTables` (D-157). */
  readonly view: string;
  /** Base tables named by the declaration (metadata only, D-097). */
  readonly tables: readonly string[];
  /** The view's own permission; null keeps the invoker behaviour (D-098). */
  readonly permission: string | null;
  /** null when a declared permission could not be read, so the mode is unknown. */
  readonly access: "invoker" | "definer" | null;
  readonly unknown: boolean;
  /** Routes whose dbTables name this view, sorted by label; computed from route-view edges. */
  readonly usedByRoutes: readonly UsedByRoute[];
}

/**
 * An origin a page calls (#251). The node carries the origin; the outbound edge from the page
 * carries the method evidence. Not a finding: it never sets a diagnostic.
 */
export interface ExternalGraphData {
  readonly kind: "external";
  readonly origin: string;
  /** Always false: the node exists because the call was read, not because it was not. */
  readonly unknown: boolean;
}

export type ProjectGraphNodeData =
  | PageGraphData
  | RouteGraphData
  | TableGraphData
  | ViewGraphData
  | WorkflowGraphData
  | ExternalGraphData;

/**
 * Which tables the drawn graph shows (D-179): the project's own tables only, those plus the
 * framework tables the project uses, or every table. Routes are never filtered by any of the
 * three: every route the analysis sees is project code (D-179 builds on D-163).
 */
export type GraphTableVisibility = "project" | "used" | "all";

export interface ProjectGraphNode {
  readonly id: string;
  readonly kind: GraphNodeKind;
  readonly label: string;
  readonly sourceFile: string | null;
  readonly position: GraphPosition;
  readonly data: ProjectGraphNodeData;
  /**
   * Legacy draw flag, always true from the model builder (issue #186): search dimming is the
   * canvas surface's debounced match set now, never a per-node model field. Kept for the
   * retired React Flow cards that still read it.
   */
  readonly matched: boolean;
  /** Table columns or view base tables are hidden when the node was collapsed earlier. */
  readonly collapsed: boolean;
}

export interface ProjectGraphEdge {
  readonly id: string;
  readonly kind: GraphEdgeKind;
  readonly source: string;
  readonly target: string;
  readonly label: string | null;
  /** A route-table or route-view edge reached through audited elevation. */
  readonly access?: "elevated";
}

export interface ProjectGraphStats {
  readonly pages: number;
  readonly routes: number;
  readonly tables: number;
  readonly views: number;
  readonly workflows: number;
  readonly edges: number;
  readonly hiddenEdges: number;
  /** Nodes removed by the table-visibility choice (0 in "all" mode, D-179). */
  readonly hiddenNodes: number;
  /**
   * Matching nodes. The builder reports every node (the model carries no query); the panel
   * overrides this with the debounced match count before the toolbar shows it.
   */
  readonly matches: number;
  readonly unknownNodes: number;
  /** Page → page explicit navigation edges. */
  readonly pageLinks: number;
  /** Route → table edges reached through audited elevation. */
  readonly elevatedEdges: number;
}

export interface ProjectGraphViewInput {
  readonly graph: ProjectGraph;
  /** Saved positions from `.facilis/graph.json`; stale ids are ignored. */
  readonly positions?: Readonly<Record<string, GraphPosition>>;
  /** Edge kinds the layout hides. */
  readonly hiddenEdgeKinds?: readonly GraphEdgeKind[];
  /**
   * Which framework tables to draw (D-179): "all" (default) hides nothing, "project" hides
   * every framework table, "used" hides only those the project's own facts reference.
   */
  readonly tableVisibility?: GraphTableVisibility;
  readonly collapsed?: Readonly<Record<string, boolean>>;
}

export interface ProjectGraphView {
  readonly nodes: readonly ProjectGraphNode[];
  readonly edges: readonly ProjectGraphEdge[];
  readonly stats: ProjectGraphStats;
}

/** Canonical edge-kind order, used by the filters, serialiser and legend. */
export const GRAPH_EDGE_KINDS = [
  "fk",
  "relation",
  "route-table",
  "page-route",
  "page-link",
  // Appended, never inserted: the persisted hiddenEdges list is ordered by this array, so a new
  // kind in the middle would churn every saved layout (and the AI's plan diffs).
  "route-view",
  "view-base",
  "page-external",
] as const satisfies readonly GraphEdgeKind[];

/**
 * The layout columns, in CSS pixels. Views are schema objects too, so they share the tables
 * column (below it, behind a gap); workflows get the fourth column and external origins the
 * fifth, farthest right because their arrow leaves the project.
 */
export const GRAPH_COLUMNS = {
  page: 0,
  route: 344,
  table: 680,
  view: 680,
  workflow: 1016,
  // Outbound calls sit right of everything: the arrow leaves the project toward the origin.
  external: 1352,
} as const;
