/** Stable analyzer reason codes of the D-20261213 layout-drift family (one per surface). */
export const LAYOUT_DRIFT = {
  routesOutsideRouteDirs: "routes-outside-route-dirs",
  schemaUnresolved: "schema-unresolved",
  tablesUnresolved: "tables-unresolved",
  viewsUnresolved: "views-unresolved",
  localesUnresolved: "locales-unresolved",
  jobsUnresolved: "jobs-unresolved",
  workflowsUnresolved: "workflows-unresolved",
  pagesUnresolved: "pages-unresolved",
} as const;
