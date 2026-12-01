// The project's own docs in the prompt context (#259, D-235, D-20261130).
//
// The full-stack templates ship docs/ARCHITECTURE.md, docs/AUTH.md and docs/DECISIONS.md.
// Reading them back keeps a turn consistent with the decisions an earlier turn recorded,
// instead of re-deriving the architecture from the source and contradicting them. The
// section is bounded here, like every other project source, so a long decision log cannot
// crowd out the code; a static template ships no docs/ and gets no section at all.

/** In reading order: the shape, then the auth surface, then the log behind both. */
export const PROJECT_DOC_PATHS = [
  "docs/ARCHITECTURE.md",
  "docs/AUTH.md",
  "docs/DECISIONS.md",
] as const;

/** One entry of the docs set, project-relative. */
export interface ProjectDoc {
  path: string;
  content: string;
}

/** Same cap as DESIGN.md: the project's own decisions, not a second contract. */
export const PROJECT_DOC_CHAR_CAP = 2_000;
/** The three files together, so the context stays about 4 000 characters. */
export const PROJECT_DOCS_CHAR_CAP = 4_000;

export const PROJECT_DOCS_INTRO =
  "These are this project's own decisions: follow them, and update the file in the same turn when your change makes it stale.";
