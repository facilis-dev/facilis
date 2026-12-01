// The two text edits a page scaffold needs on the template's OWN files (issue #264): the route
// entry in `src/app.tsx` and the nav entry in the layout it renders.
//
// Both are anchored on what the template actually has (the layout group's open tag, the first
// NavLink block), never on a line number: the project is the user's, and the scaffold must
// refuse rather than guess when the anchor is missing.

import { refused, type ScaffoldAttempt } from "./scaffold-types";

const LAYOUT_OPEN = /<Route\s+element=\{<([A-Za-z0-9_]+)\s*\/>\}>/;
const PAGE_IMPORT = /^import \{ [A-Za-z0-9_]+ \} from "(\.\/pages\/[^"]+)";$/;
const CATCH_ALL = /^\s*<Route\s+path="\*"/;
const IMPORT_LINE = /^import .*;$/;

export interface RouteEntryInput {
  readonly component: string;
  readonly routePath: string;
  /** Project-relative path of the page file (`src/pages/<slug>.tsx`). */
  readonly importPath: string;
}

export interface LayoutTarget {
  /** The component `app.tsx` renders as the layout element, e.g. `AppLayout`. */
  readonly component: string;
  /** Module specifier as written in the import. */
  readonly specifier: string;
  /** Project-relative file of the layout. */
  readonly path: string;
}

function indentOf(line: string): string {
  return /^\s*/.exec(line)?.[0] ?? "";
}

function lineIndexOf(source: string, index: number): number {
  return source.slice(0, index).split("\n").length - 1;
}

/** The layout file `app.tsx` renders (the app chrome the nav entry belongs to), or null. */
export function layoutTarget(source: string): LayoutTarget | null {
  const component = LAYOUT_OPEN.exec(source)?.[1];
  if (component === undefined) return null;
  const importLine = new RegExp(
    "^import \\{ " + component + ' \\} from "(\\.\\/[^"]+)";$',
    "m",
  ).exec(source);
  const specifier = importLine?.[1];
  if (specifier === undefined) return null;
  return { component, specifier, path: specifier.replace(/^\.\//, "src/") };
}

function routeEntryLines(input: RouteEntryInput, indent: string, guard: boolean): string[] {
  if (!guard) {
    return [
      indent + '<Route path="' + input.routePath + '" element={<' + input.component + " />} />",
    ];
  }
  const child = indent + "  ";
  return [
    indent + "<Route",
    child + 'path="' + input.routePath + '"',
    child + "element={",
    child + "  <RequireAuth>",
    child + "    <" + input.component + " />",
    child + "  </RequireAuth>",
    child + "}",
    indent + "/>",
  ];
}

/** `app.tsx` with the page's import line and its route entry added. */
export function insertRouteEntry(source: string, input: RouteEntryInput): ScaffoldAttempt<string> {
  if (source.includes('path="' + input.routePath + '"')) {
    return refused("already-routed", 'app.tsx already routes "' + input.routePath + '".');
  }
  if (!source.includes("</Routes>")) {
    return refused("no-route-table", "src/app.tsx has no <Routes> block to add the page to.");
  }
  const lines = source.split("\n");
  const specifier = "./" + input.importPath.replace(/^src\//, "");
  const newImport = "import { " + input.component + ' } from "' + specifier + '";';
  const pageImports = lines
    .map((line, index) => ({ index, specifier: PAGE_IMPORT.exec(line)?.[1] }))
    .filter(
      (entry): entry is { index: number; specifier: string } => entry.specifier !== undefined,
    );
  const plainImports = lines
    .map((line, index) => ({ line, index }))
    .filter((entry) => IMPORT_LINE.test(entry.line));
  const importAt =
    pageImports.find((entry) => entry.specifier > specifier)?.index ??
    (pageImports.at(-1)?.index ?? plainImports.at(-1)?.index ?? -1) + 1;
  if (importAt <= 0) {
    return refused("no-route-table", "src/app.tsx has no import block to add the page to.");
  }
  // The route entry goes where the template puts its pages: just inside the layout group, or
  // before the catch-all when the page is a top-level route with no layout.
  const groupMatch = LAYOUT_OPEN.exec(source);
  const catchAll = lines.findIndex((line) => CATCH_ALL.test(line));
  const closing = lines.findIndex((line) => line.trim() === "</Routes>");
  const routeAt =
    groupMatch !== null
      ? lineIndexOf(source, groupMatch.index) + 1
      : catchAll >= 0
        ? catchAll
        : closing;
  if (routeAt < 0) {
    return refused("no-route-table", "src/app.tsx has no </Routes> block to add the page to.");
  }
  const indent =
    groupMatch !== null
      ? indentOf(lines[lineIndexOf(source, groupMatch.index)] ?? "") + "  "
      : indentOf(lines[routeAt] ?? "") + "  ";
  const entry = routeEntryLines(input, indent, source.includes("<RequireAuth>"));
  const output = [...lines];
  // Insert the later edit first so the earlier index never shifts.
  const insertions = [
    { at: routeAt, lines: entry },
    { at: importAt, lines: [newImport] },
  ].toSorted((left, right) => right.at - left.at);
  for (const insertion of insertions) output.splice(insertion.at, 0, ...insertion.lines);
  return { ok: true, value: output.join("\n") };
}

export interface NavInsertion {
  readonly content: string;
}

/**
 * Adds a nav entry by cloning the layout's first NavLink (its classes and icon are the
 * template's), or reports null when the layout has no NavLink list to extend.
 */
export function insertNavEntry(
  source: string,
  input: { readonly routePath: string; readonly navKey: string },
): ScaffoldAttempt<NavInsertion | null> {
  const start = source.indexOf("<NavLink");
  const end = start < 0 ? -1 : source.indexOf("</NavLink>", start);
  if (start < 0 || end < 0) return { ok: true, value: null };
  const block = source.slice(start, end + "</NavLink>".length);
  // A label the scaffold cannot rewrite is a nav entry the model must write by hand.
  if (!/\{t\("[^"]+"\)\}/.test(block)) return { ok: true, value: null };
  const clone = block
    .replace(/to="[^"]*"/, 'to="' + input.routePath + '"')
    .replace(/\{t\("[^"]+"\)\}/, '{t("' + input.navKey + '")}');
  const lineStart = source.lastIndexOf("\n", start) + 1;
  const indent = indentOf(source.slice(lineStart, start));
  const indented = clone
    .split("\n")
    .map((line, index) => (index === 0 ? indent + line : line))
    .join("\n");
  const lineEnd = source.indexOf("\n", end + "</NavLink>".length);
  const tail = lineEnd < 0 ? source.length : lineEnd;
  return {
    ok: true,
    value: { content: source.slice(0, tail) + "\n" + indented + source.slice(tail) },
  };
}
