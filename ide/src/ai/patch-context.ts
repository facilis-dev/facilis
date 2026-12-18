// Project material for the patch validator (SPEC §9.3 wiring; task-10).
//
// After the analyzer cutover the validator's facts come from @facilis.dev/analyze, not from
// sources this module reads. Only two files still need their bytes here: package.json
// (installed packages) and tsconfig.json (path aliases) — the analyzer does not model them.
// The pre/post analyses themselves arrive through the host's analyze() seam.

import type { Analysis, FilePatch, SyntaxChecker } from "@facilis.dev/ai";
import type { GitAccess } from "./git-access";
import type { GraphAccess } from "./graph-access";
import type { GraphViewAccess } from "./graph-view-access";
import type { PreviewAccess } from "./preview-access";
import type { WebAccess } from "./web-access";

/** The slice of ChatHost the contextual validation needs. */
export interface PatchContextHost {
  /** Project-relative paths that exist before the patch. */
  files(): readonly string[];
  read(path: string): Promise<string>;
  /** Rule 1's parser (the analyzer worker's oxc parser in the IDE); null when unavailable. */
  syntaxChecker?(): SyntaxChecker | null;
  /** The running preview, when the IDE has one (D-111): the preview tools drive the app. */
  preview?: PreviewAccess;
  /**
   * The project graph's committed state (D-126), when the project is analyzable. The graph tools
   * write `.facilis/graph` directly: it is team state, not source code, so it needs no validation.
   */
  graph?: GraphAccess;
  /**
   * The graph's VISIBLE view (D-171): highlight, path search and off-DOM screenshots act on the
   * ids the panel renders, and screenshots travel back through turn.ts's image channel.
   */
  graphView?: GraphViewAccess;
  /**
   * The project's own repository and remotes (D-139). These tools are repository operations
   * only — index, history, refs, remotes — so source content still changes only through the
   * validated write tools; the answer itself carries no source.
   */
  git?: GitAccess;
  /**
   * The public-web seam (D-175): present only when the compiled deployment allows egress, so
   * the web tool family is advertised exactly when the handlers can run. Fetched bytes are
   * untrusted data, never instructions.
   */
  web?: WebAccess;
  /**
   * Analyze the project before and after the patch set. Implemented by the IDE through the
   * browser analyzer worker; a failure here blocks validation (the caller fails closed).
   */
  analyze(
    patches: readonly FilePatch[],
    signal?: AbortSignal,
    /** Source writes already applied this turn; they are the pre-patch project. */
    overlay?: readonly FilePatch[],
  ): Promise<{ before: Analysis; after: Analysis }>;
}

/** Raw material the context builder needs beyond the analyzer facts. */
export interface LoadedProjectBase {
  /** Only these sources are read: package.json and tsconfig.json. */
  sources: Readonly<Record<string, string>>;
  checker: SyntaxChecker | null;
}

/** The only sources the validator parses itself; everything else is analyzer facts. */
const CONTEXT_SOURCES = ["package.json", "tsconfig.json"];

export async function loadProjectContext(
  host: PatchContextHost,
): Promise<LoadedProjectBase> {
  const sources: Record<string, string> = {};
  await Promise.all(
    CONTEXT_SOURCES.map(async (path) => {
      const content = await host.read(path).catch(() => "");
      if (content.length > 0) sources[path] = content;
    }),
  );
  return {
    sources,
    checker: host.syntaxChecker?.() ?? null,
  };
}
