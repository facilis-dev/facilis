// A renamed folder in the VFS must reach the graph (D-20261213, #346).
//
// The browser can only analyze what the IDE's selection hands it: a tree the selection does not
// recognize never reaches the analyzer, so "the graph refreshed" is not evidence that it saw
// the file. This walks the real pipeline — select from the snapshot, analyze, read the facts —
// over examples/todo-app and repeats it with `locales/` renamed to `i18n/`, the rename from the
// epic's probe matrix. The renamed case must (a) drop the locale catalogs, (b) produce the
// layout-drift error, and (c) name the withheld folder, so the IDE tells the user instead of
// rendering a quieter project.
import { analyzeProject, type Analysis } from "@facilis.dev/analyze";
import { describe, expect, it } from "vitest";
import { selectAnalysisFiles, unanalyzedFolders } from "./analyze-files";
import { IDE_TRANSPORT } from "./analysis-transport";
import { exampleProjectFiles } from "./example-template";
import { frameworkProjectFiles } from "./framework-sources";
import { createBrowserOxcParser } from "./oxc-browser";

const parser = createBrowserOxcParser();
const ROOT = "/projects/app";
const abs = (path: string): string => ROOT + "/" + path;

/** The VFS snapshot the IDE sees: the example's project source, no node_modules. */
const snapshot: Readonly<Record<string, string>> = exampleProjectFiles();

/** The file map the IDE analyzes for one snapshot: selection, then framework source merged in. */
function analyzeSnapshot(source: Readonly<Record<string, string>>): {
  readonly analysis: Analysis;
  readonly selected: readonly string[];
  readonly hints: readonly { folder: string; files: number }[];
} {
  const selection = selectAnalysisFiles(Object.keys(source).map(abs), ROOT);
  if (!selection.ok) throw new Error(selection.error);
  const read = new Map<string, string>();
  for (const path of selection.paths) {
    const text = source[path];
    if (text !== undefined) read.set(path, text);
  }
  const merged = new Map(frameworkProjectFiles());
  for (const [path, text] of read) merged.set(path, text);
  return {
    analysis: analyzeProject({ files: merged, parser, transport: IDE_TRANSPORT }),
    selected: selection.paths,
    hints: unanalyzedFolders(Object.keys(source).map(abs), ROOT),
  };
}

/** The same project with one tree renamed, the way a user moves it in the explorer. */
function withRenamedTree(
  source: Readonly<Record<string, string>>,
  from: string,
  to: string,
): Record<string, string> {
  const moved: Record<string, string> = {};
  for (const [path, text] of Object.entries(source)) {
    moved[path.startsWith(from) ? to + path.slice(from.length) : path] = text;
  }
  return moved;
}

function localesOf(analysis: Analysis): string[] {
  return Object.keys(analysis.locales).toSorted();
}

describe("layout selection follows a renamed tree", () => {
  it("analyzes the locales of the example as they are", () => {
    const { analysis, selected, hints } = analyzeSnapshot(snapshot);
    expect(localesOf(analysis)).toEqual(["en", "it"]);
    expect(selected.filter((path) => path.startsWith("locales/"))).toEqual([
      "locales/en.json",
      "locales/it.json",
    ]);
    expect(hints).toEqual([]);
    expect(analysis.diagnostics.filter((entry) => entry.code === "locales-unresolved")).toEqual([]);
  });

  it("drops the catalogs, reports the drift and names the folder once it is renamed", () => {
    const renamed = withRenamedTree(snapshot, "locales/", "i18n/");
    const { analysis, selected, hints } = analyzeSnapshot(renamed);
    // (a) the graph lost the catalogs, because the selection never saw the folder
    expect(localesOf(analysis)).toEqual([]);
    expect(selected.some((path) => path.startsWith("i18n/"))).toBe(false);
    // (b) the analyzer's fail-loud check fires instead of a quieter project
    expect(
      analysis.diagnostics.some(
        (entry) => entry.code === "locales-unresolved" && entry.severity === "error",
      ),
    ).toBe(true);
    // (c) the IDE says which folder it withheld, which the analyzer cannot know
    expect(hints).toEqual([{ folder: "i18n", files: 2 }]);
  });

  it("keeps every other surface when only one tree moves", () => {
    const before = analyzeSnapshot(snapshot).analysis;
    const after = analyzeSnapshot(withRenamedTree(snapshot, "locales/", "i18n/")).analysis;
    expect(after.tables.map((table) => table.name).toSorted()).toEqual(
      before.tables.map((table) => table.name).toSorted(),
    );
    expect(after.routes.length).toBe(before.routes.length);
  });
});
