// The project docs a full-stack generated project ships (issue #255, D-235): architecture,
// auth surface and the decision log. A static template gets none of them — a site has a
// content tree (src/content/docs/), not a maintainer's manual.
//
// One source for both full-stack templates: the server layout, the auth surface and the
// schema story are the same in the bare and the reference app, so the docs cannot drift
// between them.

import architecture from "./project-docs/architecture.md?raw";
import auth from "./project-docs/auth.md?raw";
import decisions from "./project-docs/decisions.md?raw";

/** The project docs set, keyed by the path each file lands at in the generated project. */
export const PROJECT_DOCS: Readonly<Record<string, string>> = {
  "docs/ARCHITECTURE.md": architecture,
  "docs/AUTH.md": auth,
  "docs/DECISIONS.md": decisions,
};
