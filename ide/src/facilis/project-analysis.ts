import type { Analysis } from "@facilis.dev/analyze";
import type { IdeController } from "@/vv/controller";
import type { UnanalyzedFolder } from "./analyze-files";

/**
 * Result of one browser-side analysis of the active project.
 *
 * `layoutHints` names the top-level folders the IDE's selection withheld because the layout
 * contract does not own them (analyze-files.ts). The analyzer can never report them: a file the
 * selection drops never reaches it. Empty when no root was known (a patch or release diff).
 */
export type ProjectAnalysisResult =
  | {
      readonly ok: true;
      readonly analysis: Analysis;
      readonly layoutHints: readonly UnanalyzedFolder[];
    }
  | { readonly ok: false; readonly error: string };

/**
 * The project's DSL sources as the IDE read them out of the VFS, plus the folders the selection
 * withheld. A caller that only needs the file map ignores `hints`; the graph panel renders them.
 */
export type ProjectSourceResult =
  | {
      readonly ok: true;
      readonly files: ReadonlyMap<string, string>;
      readonly hints: readonly UnanalyzedFolder[];
    }
  | { readonly ok: false; readonly error: string };

/** Loader contract consumed by the project-graph panel. */
export type ProjectAnalysisLoader = (controller: IdeController) => Promise<ProjectAnalysisResult>;

export const PROJECT_ANALYSIS_LOADER = "loadProjectAnalysis" as const;
