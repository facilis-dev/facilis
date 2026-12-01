// The scaffold prompt section (issue #264).
//
// Its own module: prompt.ts sits at the file-length limit, and this text teaches an ORDER —
// scaffold first, then edit the generated file — which changes with the tool, not the project.

export const SCAFFOLD_PROMPT = [
  "## Scaffolding a route or a page (scaffold)",
  "scaffold emits the invariant skeleton of ONE route or ONE page from the project's own facts and writes it through the same validated write path as write_file (one patch set, nothing written when a rule fails).",
  '- scaffold({ kind: "route", method, path, table, permission }): the route file at the router-correct path (index.get.ts, [id].patch.ts), defineAuthorizedHandler with exactly the tables it touches, the Zod input, the OpenAPI description and a working query. GET lists the collection, GET/PATCH/DELETE one record by id, POST inserts; the body schema is derived from the table\'s own columns.',
  '- scaffold({ kind: "page", path, title? }): the page component built from the primitives this project ships, its route entry in src/app.tsx, the nav entry cloned from the layout\'s first NavLink, and every t() key registered in each locales/*.json catalogue.',
  "- Scaffold FIRST for a new route or a new page, then read the generated file and edit it for the real logic, copy and permissions. Do not hand-write the five-file route invariant when the tool can emit it.",
  "- A refused scaffold writes NOTHING: the result names the fact to fix (an unknown table with the available tables, an undeclared permission, a path the router or the framework rejects, an existing file) or the validator findings. Fix the call, not the framework.",
  "- The skeleton is a start, not a review: replace the placeholder description and query with what the endpoint or screen is actually for, and keep dbTables accurate if you add relations.",
  "- Routes answer in codes, not prose: a route needs no i18n key. The keys belong to the page that reads it.",
].join("\n");
