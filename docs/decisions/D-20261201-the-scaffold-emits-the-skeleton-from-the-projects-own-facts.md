# D-20261201-the-scaffold-emits-the-skeleton-from-the-projects-own-facts — The scaffold emits the skeleton from the project's own facts

**Status:** accepted (2026-12-01)

A route is a five-file invariant the model had to re-derive by hand for every endpoint: an
authorized wrapper, an accurate `dbTables` list, a Zod input, an OpenAPI description and the
router-correct file name (SPEC §4.2, §7.4, §9.3). The structural rejections in the 0.1.12
re-test were mostly this class — a route missing `dbTables`, a `t()` key never registered,
incomplete metadata — and each one cost a repair turn for boilerplate that three facts
(method, path, table) fully determine (issue #264).

**Decision.**

- `scaffold({ kind: "route", method, path, table, permission })` writes one route file at the
  path the Nitro file router derives (`index.get.ts`, `[id].patch.ts`, nested
  `[id]/files/index.post.ts`), with `defineAuthorizedHandler`, `dbTables: [<table>]`, the
  Zod input for the method, an English description, and a working query. GET lists the
  collection, GET/PATCH/DELETE one record by id, POST inserts. The body schema and the Drizzle
  values are derived from the table's own columns (`scaffold-fields.ts`): a timestamp becomes
  `z.iso.datetime()` and `new Date(...)`, a column with a default is optional, the owner
  column is `auth.userId` (never client-supplied) and the tenant column is left to its default.
- `scaffold({ kind: "page", path, title? })` writes one page under `src/pages/` built from the
  primitives the OPEN project ships (`Page`/`EmptyState` when present, a plain section
  otherwise), adds the import and the route entry to `src/app.tsx` (inside the layout group the
  template already uses, guarded when the group's pages are), clones the layout's first
  `NavLink` for the nav entry, and registers every `t()` key in each `locales/*.json`
  catalogue.
- **By construction, still validated.** The whole patch set is validated together with the same
  24-rule validator before the first byte, then written file by file through `ChatWrites` — the
  write family's own engine, so the clean-tree gate, the findings-as-data contract and the
  turn's undo journal apply unchanged. The scaffold has no VFS path of its own.
- **Facts, not templates inside the tool.** The skeletons live in dedicated template modules
  beside the tool (`ide/src/ai/scaffold/scaffold-route-content.ts`, `scaffold-page.ts`), and
  the tests run the REAL analyzer over the generated files (zero findings for every method) and
  over the catalogue edit: a change in the route conventions breaks the test instead of
  drifting from a string. The refused cases name the fact to fix: an unknown table with the
  available tables, an undeclared permission with the declared ones, a path outside the router
  conventions or inside the framework's reserved list (the analyzer's own, D-215), an existing
  file, or a required column whose type has no Zod mapping (refused, never guessed).
- **API responses are codes, not prose (invariant/SPEC §8).** A route registers no i18n key;
  the keys belong to the page that reads it. A page's keys are added to every catalogue, so
  rule 13's parity check (D-218) stays green, and removing a key from `locales/en.json` makes
  the validator flag the page — the key is real, not decorative.
- The prompt teaches the order (`prompt-scaffold.ts`): scaffold first for a route or a page,
  then read the generated file and edit it for the real logic, copy and permissions.

**Rejected.** *A longer prompt with a route example*: helps a human, still asks the model to
copy five files correctly, and a tool cannot forget a key. *Generating the whole feature (schema
plus routes plus UI) in one call*: too opinionated — the scaffold stops at the invariant
skeleton and leaves product decisions to the model and the user. *Rendering the skeleton from an
existing route file's bytes*: a project's route is user code (it may be half-edited or carry a
one-off query), so copying it would propagate its bugs; the facts plus a template module are the
stable source. *A page scaffold that rewrites `app.tsx` structurally*: it inserts at the
template's own anchors (the layout group's open tag, the catch-all) and REFUSES when neither
exists, rather than reformatting a file the user owns.
