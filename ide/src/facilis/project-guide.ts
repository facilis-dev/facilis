// The build guide every generated project ships (issue #255, D-235): one source, four
// templates.
//
// The body is markdown in project-guide.md, imported raw, so the guide a project reads is the
// file a human edits here — there is no second copy to drift. It lives with the IDE rather
// than in an example because all four templates ship the same guide; the templates differ in
// what they already have, and the guide explains that difference.

import guide from "./project-guide.md?raw";

/** Where the guide lands in a generated project. */
export const GUIDE_PATH = "GUIDE.md";

/** The guide body: identical in every template, so it cannot drift between them. */
export const GUIDE_MD: string = guide;
