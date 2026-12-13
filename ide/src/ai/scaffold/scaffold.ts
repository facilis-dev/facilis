// The scaffold tool's orchestration (issue #264): facts → skeleton → ONE validated patch set →
// the write engine the turn already uses.
//
// Nothing here writes the VFS directly. The whole set is validated together first (so a route
// file that imports a page written in the same call resolves), then written file by file
// through ChatWrites, which owns the git gate, the validator and the turn's undo journal.

import type { Analysis, FilePatch, TableFact } from "@facilis.dev/ai";
import { PROJECT_LAYOUT } from "@facilis.dev/analyze/layout";

import {
  apply,
  patchOf,
  rejected,
  type ScaffoldDeps,
  type ScaffoldFile,
  type ScaffoldResult,
} from "./scaffold-apply";
import { insertLocaleKeys } from "./scaffold-locales";
import { insertNavEntry, insertRouteEntry, layoutTarget } from "./scaffold-entries";
import { planPage, pageTarget } from "./scaffold-page";
import { planRoute } from "./scaffold-route";
import type { ScaffoldMethod } from "./scaffold-types";

export type {
  ScaffoldApplied,
  ScaffoldDeps,
  ScaffoldFile,
  ScaffoldRejected,
  ScaffoldResult,
} from "./scaffold-apply";

export interface ScaffoldRouteInput {
  readonly method: ScaffoldMethod;
  readonly path: string;
  readonly table: string;
  readonly permission: readonly string[];
}

export interface ScaffoldPageInput {
  readonly path: string;
  readonly title?: string | undefined;
}

const SCHEMA_PATH = PROJECT_LAYOUT.schema.entry;
const APP_PATH = PROJECT_LAYOUT.client.appFile;
const LOCALE_DIR = PROJECT_LAYOUT.locales.dir;

function tableLookup(facts: Analysis, name: string): TableFact | undefined {
  return facts.tables.find((table) => table.name === name || table.binding === name);
}

/** A validator-clean route file for one table, at the path the file router derives. */
export async function scaffoldRoute(
  deps: ScaffoldDeps,
  input: ScaffoldRouteInput,
): Promise<ScaffoldResult> {
  const facts = await deps.analysis();
  const table = tableLookup(facts, input.table);
  if (table === undefined) {
    const names = facts.tables.map((entry) => entry.name).toSorted();
    return {
      ok: false,
      refused: "unknown-table",
      message:
        '"' +
        input.table +
        '" is not a table or view in db/schema.ts. Available: ' +
        names.join(", ") +
        ".",
    };
  }
  const declared = new Set(facts.config.permissions);
  const unknown = input.permission.filter((permission) => !declared.has(permission));
  if (unknown.length > 0) {
    return {
      ok: false,
      refused: "unknown-permission",
      message:
        "permission(s) " +
        unknown.join(", ") +
        " are not declared in facilis.config.ts. Declared: " +
        [...declared].toSorted().join(", ") +
        ".",
    };
  }
  if (!deps.host.files().includes(SCHEMA_PATH)) {
    return { ok: false, refused: "missing-schema", message: "this project has no db/schema.ts." };
  }
  const plan = planRoute({
    method: input.method,
    path: input.path,
    table,
    permission: input.permission,
  });
  if (!plan.ok) return rejected(plan);
  if (deps.host.files().includes(plan.value.filePath)) {
    return {
      ok: false,
      refused: "file-exists",
      message:
        plan.value.filePath + " already exists; scaffold a different path or edit that file.",
    };
  }
  const file: ScaffoldFile = { path: plan.value.filePath, action: "create" };
  return apply(deps, [patchOf(file, plan.value.content)], {
    kind: "route",
    notes: ["Route " + input.method + " " + plan.value.routePath + " at " + file.path + "."],
    keys: [],
  });
}

/** A page file plus the route entry, the nav entry and the catalogue keys it needs. */
export async function scaffoldPage(
  deps: ScaffoldDeps,
  input: ScaffoldPageInput,
): Promise<ScaffoldResult> {
  const files = deps.host.files();
  if (!files.includes(APP_PATH)) {
    return {
      ok: false,
      refused: "no-route-table",
      message: "this project has no src/app.tsx route table.",
    };
  }
  const target = pageTarget(input.path);
  if (!target.ok) return rejected(target);
  const appSource = await deps.host.read(APP_PATH);
  const layout = layoutTarget(appSource);
  const navKey = "nav." + target.value.slug;
  // The nav entry is derived from the layout's first NavLink; no NavLink means the page is
  // reachable by route only, which the result states instead of inventing chrome.
  let nav: { path: string; content: string } | null = null;
  if (layout !== null && files.includes(layout.path)) {
    const layoutSource = await deps.host.read(layout.path);
    const inserted = insertNavEntry(layoutSource, { routePath: target.value.routePath, navKey });
    if (!inserted.ok) return rejected(inserted);
    if (inserted.value !== null) nav = { path: layout.path, content: inserted.value.content };
  }
  const plan = planPage({
    path: input.path,
    title: input.title,
    pagePrimitive: files.includes("src/components/ui/page.tsx"),
    emptyState: files.includes("src/components/ui/empty-state.tsx"),
    libI18n: files.includes("src/lib/i18n.tsx"),
    nav: nav !== null,
  });
  if (!plan.ok) return rejected(plan);
  if (files.includes(plan.value.filePath)) {
    return {
      ok: false,
      refused: "file-exists",
      message: plan.value.filePath + " already exists; pick another page path or edit that file.",
    };
  }
  const routed = insertRouteEntry(appSource, {
    component: plan.value.component,
    routePath: plan.value.routePath,
    importPath: plan.value.filePath,
  });
  if (!routed.ok) return rejected(routed);

  const locales = files
    .filter((path) => path.startsWith(LOCALE_DIR) && path.endsWith(".json"))
    .toSorted();
  if (!locales.includes(LOCALE_DIR + "en.json")) {
    return {
      ok: false,
      refused: "invalid-catalogue",
      message: "this project has no locales/en.json to register the page's keys in.",
    };
  }
  const patches: FilePatch[] = [];
  for (const path of locales) {
    // Sequential for the same reason as the writes: the patches keep the catalogue order.
    // oxlint-disable-next-line no-await-in-loop
    const text = await deps.host.read(path);
    const edited = insertLocaleKeys(text, plan.value.keys);
    if (!edited.ok) return rejected(edited);
    if (edited.value !== text) patches.push({ path, action: "update", content: edited.value });
  }
  patches.push({ path: plan.value.filePath, action: "create", content: plan.value.content });
  patches.push({ path: APP_PATH, action: "update", content: routed.value });
  if (nav !== null) patches.push({ path: nav.path, action: "update", content: nav.content });
  const notes = [
    "Route " +
      plan.value.routePath +
      " → " +
      plan.value.component +
      " (" +
      plan.value.filePath +
      ").",
  ];
  notes.push(
    nav === null
      ? "The layout has no NavLink to clone, so the page is routed but not linked in the navigation."
      : "Navigation entry added to " +
          nav.path +
          " (it clones the first NavLink's classes and icon).",
  );
  return apply(deps, patches, { kind: "page", notes, keys: Object.keys(plan.value.keys) });
}
