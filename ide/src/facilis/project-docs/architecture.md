# Architecture

How this app is put together, and where a change belongs. Keep it current: it is the file the
assistant reads before it touches the server or the schema.

## One dev server

`vite.config.ts` names one plugin, `facilis()` from `@facilis.dev/vite`: the preset composes
the Tailwind layer, the framework's Nitro mount and React, and supplies the framework defaults
(project-root optimizer cache, `~` alias, dev-server port and vhosts). A static template uses
`staticApp()` from `@facilis.dev/vite/static` and passes its `prerender()` pass through
`plugins` instead. `facilis()` mounts Nitro inside Vite on the same origin, so `npm run dev` is
the whole runtime: the client, the API and the database live in one process. Nitro's options
come from `facilis.config.ts`; this app never names Nitro directly.

## Client (`src/`)

| Path              | Job                                                                                                                                     |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app.tsx`     | The one explicit route table. A route is a literal `<Route path="…">`, never a generated map: the analyzer reads it statically (D-092). |
| `src/pages/`      | One file per route: data plus view.                                                                                                     |
| `src/layouts/`    | Shells that know the router and the session.                                                                                            |
| `src/components/` | App-specific pieces; `src/components/ui/` holds the shadcn-style primitives, copied into the project and owned by it.                   |
| `src/lib/`        | Pure helpers: the fetch wrapper (`api.ts`), session guards, theme, i18n, dates.                                                         |
| `src/styles.css`  | The Tailwind entry and the role tokens — the only stylesheet (D-185).                                                                   |

Copy for the UI goes through `t()` with keys in `locales/en.json` and `locales/it.json` (exact
parity). Localised data goes through `@facilis.dev/i18n-db`, never a column per language.

## Server (`server/`)

Every route is a file under `server/routes/api/` named by the Nitro file router
(`index.get.ts`, `[id].patch.ts`, …) and written with `defineAuthorizedHandler`, whose first
argument is the declaration: `permission`, the Zod `query`/`body`, `dbTables` (every relation
the handler reads or writes) and `description`. The declaration is checked statically and
enforced at runtime — a missing table, permission or schema entry fails the build, not the
request (D-157, D-162).

Long-running work is a job under `server/jobs/`, registered with `defineJob`; a workflow composes
jobs and declares nothing itself. Both run under the system identity, so the `dbTables` they
touch are declared on the job (D-162).

## Data (`db/`)

`db/schema.ts` is the single schema declaration: the Drizzle tables, their policies and the
re-exported framework tables. Every table is exactly one class (D-136): RLS-scoped, which is
what grants the app role access, or system-only, reachable through the audited system identity
alone. The example ships no DDL: the dev boot materialises the declaration in PGlite, and the
release pipeline renders the SQL artifact the operator applies (D-158).

## Conventions this app follows

- Files stay under 300 lines; a file that grows past it is split, never excluded.
- Named exports only, kebab-case file names, PascalCase components.
- No `any`; input is validated with Zod and an invalid one is a `400`.
- A user-facing string is a `t()` key, never prose in a component.
- Generated output (`dist/`, `.turbo/`, `.facilis/`) stays out of git.
