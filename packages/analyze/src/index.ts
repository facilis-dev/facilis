/**
 * @facilis.dev/analyze — static facts for the Facilis project DSL.
 *
 * Zero build-time execution: the caller supplies a file map and an injected parser; the
 * analyzer interprets the declared DSL (routes, config, Drizzle schema, relations, pages).
 * The Node parser adapter lives on the `@facilis.dev/analyze/node` subpath so the main entry
 * stays browser-safe.
 */
export { analyzeProject, CONVENTIONAL_TRANSPORT } from "./analyze.ts";
export { CLIENT_CAPABILITY_KINDS, SURFACE_CLASSES } from "./types-surface.ts";
export type {
  ClientCapabilityDeclarationFact,
  ClientCapabilityFact,
  ClientCapabilityKind,
  ClientCapabilityMismatchCode,
  ClientCapabilityMismatchFact,
  ClientSurfaceFacts,
  DynamicCodeFact,
  DynamicCodeForm,
  ForbiddenImportFact,
  RawDbCallFact,
  RouteSurfaceFact,
  SecuritySurfaceFacts,
  ServerExtensionFact,
  ServerExtensionKind,
  SurfaceClass,
  SurfaceDeclarationFact,
  SurfaceFact,
  SurfaceKind,
  SurfaceSummary,
} from "./types-surface.ts";
export type { AnalyzeInput } from "./analyze.ts";
export { buildProjectGraph } from "./graph.ts";
export type { GraphInput } from "./graph.ts";
// The lens diagnostics contract (D-220, #189): stable codes + structured params, no prose.
export {
  buildGraphDiagnostics,
  GRAPH_DIAGNOSTIC_CODES,
  type GraphDiagnostic,
  type GraphDiagnosticCode,
  type GraphDiagnosticParamMap,
} from "./graph-diagnostics.ts";
export { ROUTE_DESCRIPTION_MAX_CHARS } from "./passes/route-description.ts";
// The fail-closed prerender eligibility contract (D-202), shared with both build gates.
export { formatPrerenderReasons, prerenderBuildErrors } from "./passes/prerender.ts";
// The stable route id shared by facts, the graph and the prerender data join (D-202).
export { routeFactId } from "./passes/route-location.ts";
// The fixed service -> table surface (D-199), shared with AI validator rule 18.
export { SERVICE_TABLES } from "./passes/route-services.ts";
// The framework-owned route paths (invariant 6, D-215), shared with AI validator rule 23.
export {
  isReservedRouteFile,
  RESERVED_ROUTE_DIRS,
  RESERVED_ROUTE_PATHS,
  reservedRoutePathOf,
  type ReservedRoutePath,
} from "./reserved-route-paths.ts";
// The GET side-effect contract (D-212), shared with AI validator rule 21.
export {
  FRAMEWORK_GET_READ_EXEMPTIONS,
  FRAMEWORK_GET_WRITE_EXEMPTIONS,
  isGetLikeMethod,
  routeGetSideEffects,
  type GetSideEffects,
} from "./passes/route-get-effects.ts";
// The table access-class contract (D-211), shared with AI validator rule 20.
export { tableClassOf, type TableClass } from "./passes/schema-class.ts";
// The raw-client module list (invariant 5, D-213), shared with AI rule 9 and the route gate.
export { isRawDbImport } from "./raw-db-imports.ts";
// Locale parity (rule 13, D-218), shared with the analyzer diagnostic and the AI validator.
export {
  DEFAULT_LOCALE,
  localeParityGaps,
  type LocaleParityDirection,
  type LocaleParityGap,
} from "./locale-parity.ts";
// The seed-only auth tables and literal raw-SQL writes (invariant 8, D-214), shared with rule 22.
export {
  rawSqlSystemWriteSites,
  readRawSqlArgument,
  SYSTEM_ONLY_AUTH_TABLES,
  systemTableWrites,
  type RawSqlSystemWriteSite,
  type RawSqlUsage,
} from "./raw-sql-system-tables.ts";
export { createModuleGraph } from "./module-graph.ts";
export type { Binding, ModuleGraph, ProjectFile } from "./module-graph.ts";
export { createPathResolver, normalizePath } from "./path-resolver.ts";
export type { PathAlias } from "./path-resolver.ts";
export type { Parser, ParseError, ParsedModule, SourceComment } from "./parser.ts";
export { diagnostic, error, info, warning } from "./diagnostics.ts";
export { computeRevision } from "./revision.ts";
// The plan-shaped view of the schema facts (the Release Preview's planSchema input, #47).
export { schemaSnapshotFromAnalysis } from "./schema-snapshot.ts";
// The one id spelling shared by graph nodes and edges (D-092), for UI joins by node id.
export { externalId, pageId, routeId, tableId, viewId, workflowId } from "./graph-ids.ts";
export type { TransportSpec } from "./passes/clients.ts";
// Job facts live in types-jobs.ts (the 300-line split of types.ts), so export them here.
export type { JobFact, JobRelationsFact } from "./types-jobs.ts";
export type * from "./types.ts";
export type { ConfigRuntimeFacts, RuntimeKeyFact, RuntimeKeyState } from "./types-runtime.ts";
