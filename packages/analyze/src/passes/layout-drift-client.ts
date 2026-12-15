/**
 * The client and config half of the layout-drift family (D-20261213): a locale, job, workflow or
 * page surface the project declares but the discovery cannot see. Split from `layout-drift.ts`
 * so both modules stay under the 300-line limit; the orchestration and the server-side checks
 * live there.
 */

import { error } from "../diagnostics.ts";
import { PROJECT_LAYOUT } from "../layout.ts";
import type { ModuleGraph } from "../module-graph.ts";
import type { JobFact } from "../types-jobs.ts";
import type {
  ConfigFacts,
  Diagnostic,
  LocaleCatalogs,
  RouteFact,
  WorkflowFact,
} from "../types.ts";
import { LAYOUT_DRIFT } from "./layout-drift-codes.ts";
import { routeElementFiles } from "./route-element-files.ts";
import { buildRouteTable } from "./route-table.ts";
import { appFileOf } from "./screens.ts";
import { relativePath } from "./static-read.ts";

/** Client directories whose components are chrome, never a page the router should point at. */
const CLIENT_CHROME = [
  PROJECT_LAYOUT.client.pages,
  PROJECT_LAYOUT.client.components,
  PROJECT_LAYOUT.client.layouts,
  "src/lib/",
] as const;

function configFile(config: ConfigFacts): string {
  return config.source?.file ?? PROJECT_LAYOUT.config.file;
}

/** Where a declaration or a reference sits, so the message names the observed path too. */
function siteLabel(site: { readonly file: string; readonly line: number } | null): string {
  return site === null ? "project" : '"' + site.file + ":" + site.line + '"';
}

/** `config.i18n.locales` names a locale with no catalogue under `locales/`. */
export function localesUnresolved(
  config: ConfigFacts,
  locales: LocaleCatalogs,
): Diagnostic[] {
  if (config.declaredSections?.includes("i18n") !== true) return [];
  return config.locales
    .filter((locale) => locales[locale] === undefined)
    .map((locale) =>
      error(
        LAYOUT_DRIFT.localesUnresolved,
        'i18n.locales in "' +
          configFile(config) +
          '" declares "' +
          locale +
          '" but "' +
          PROJECT_LAYOUT.locales.dir +
          locale +
          '.json" does not exist: the catalogue is empty. Add it under ' +
          PROJECT_LAYOUT.locales.dir +
          ".",
        config.source,
      ),
    );
}

/** The config (or a route) uses the job surface while `server/jobs/` declares no job. */
export function jobsUnresolved(
  config: ConfigFacts,
  routes: readonly RouteFact[],
  jobs: readonly JobFact[],
): Diagnostic[] {
  if (jobs.length > 0) return [];
  const enqueues = routes.flatMap((route) => route.relations.jobEnqueues);
  const declared = config.declaredSections?.includes("jobs") === true;
  if (!declared && enqueues.length === 0) return [];
  const reason = declared
    ? enqueues.length > 0
      ? "the config declares a jobs section and a route enqueues a job"
      : "the config declares a jobs section"
    : "a route enqueues a job";
  const site = enqueues[0] ?? config.source;
  return [
    error(
      LAYOUT_DRIFT.jobsUnresolved,
      reason +
        " (" +
        siteLabel(site) +
        "), but " +
        PROJECT_LAYOUT.jobs.dir +
        " contains no job definition: the enqueue can never resolve. Declare jobs under " +
        PROJECT_LAYOUT.jobs.dir +
        ".",
      site,
    ),
  ];
}

/** The config (or a route) uses the workflow surface while `server/workflows/` is empty. */
export function workflowsUnresolved(
  config: ConfigFacts,
  routes: readonly RouteFact[],
  workflows: readonly WorkflowFact[],
): Diagnostic[] {
  if (workflows.length > 0) return [];
  const uses = routes.flatMap((route) =>
    route.relations.services.filter((use) => use.service === "workflows"),
  );
  const declared = config.declaredSections?.includes("workflows") === true;
  if (!declared && uses.length === 0) return [];
  const reason = declared
    ? uses.length > 0
      ? "the config declares a workflows section and a route starts a workflow"
      : "the config declares a workflows section"
    : "a route starts a workflow";
  const site = uses[0]?.source ?? config.source;
  return [
    error(
      LAYOUT_DRIFT.workflowsUnresolved,
      reason +
        " (" +
        siteLabel(site) +
        "), but " +
        PROJECT_LAYOUT.workflows.dir +
        " contains no workflow definition: the start can never resolve. Declare workflows under " +
        PROJECT_LAYOUT.workflows.dir +
        ".",
      site,
    ),
  ];
}

/** The router points a route at a component file outside `src/pages/`. */
export function pagesUnresolved(graph: ModuleGraph): Diagnostic[] {
  const app = appFileOf(graph);
  if (app === null) return [];
  const diagnostics: Diagnostic[] = [];
  for (const entry of buildRouteTable(graph, app)) {
    if (entry.element === null) continue;
    const outside = routeElementFiles(graph, app.path, entry.element).filter((path) => {
      const relative = relativePath(graph.root, path);
      return (
        relative.startsWith(PROJECT_LAYOUT.client.tree) &&
        !CLIENT_CHROME.some((directory) => relative.startsWith(directory))
      );
    });
    const first = outside[0];
    if (first === undefined) continue;
    diagnostics.push(
      error(
        LAYOUT_DRIFT.pagesUnresolved,
        'route "' +
          entry.path +
          '" resolves its element to "' +
          relativePath(graph.root, first) +
          '", outside ' +
          PROJECT_LAYOUT.client.pages +
          ": the page gets no page node, no preview and no page edge. Move it under " +
          PROJECT_LAYOUT.client.pages +
          ".",
        entry.source,
      ),
    );
  }
  return diagnostics;
}
