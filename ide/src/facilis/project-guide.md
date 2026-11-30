# Build guide

Read this before you add a screen, a page or a section. It names the four shapes a Facilis
project takes, the recipe for each one, and the files every step touches. The assistant reads
it too: a note written here is read before the next change.

## The four shapes

| Shape                     | Template         | What it already ships                                                                                                                                                                                                                  |
| ------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bare app                  | `starter`        | `facilis.config.ts`, the auth surface (`server/routes/api/auth/`, `src/pages/login.tsx`, `src/pages/register.tsx`, `src/lib/session.tsx`), Drizzle + PGlite (`db/schema.ts`) and the signed-in `src/pages/dashboard.tsx`               |
| Full-stack app            | `todo` (default) | the bare app plus one resource end to end — `src/pages/todos.tsx`, `src/pages/todo-detail.tsx`, `server/routes/api/todos/` — with jobs, attachments, roles and permissions                                                             |
| Vetrina (public showcase) | `showcase`       | `src/components/page-hero.tsx`, `section-heading.tsx`, `cta-band.tsx`, `feature-card.tsx`, `project-card.tsx`, `site-nav.tsx`, `site-footer.tsx`; the routes `/`, `/features`, `/showcase`, `/contact`; `/` and `/contact` prerendered |
| Docs site                 | `docs`           | Markdown/MDX pages under `src/content/docs/`, the content pipeline in `src/lib/docs.ts`, sidebar/pager/TOC, prerendered content pages                                                                                                  |

A project is one shape at creation and can grow into a second one; see "Growing into another
shape". A full-stack app with a public landing is still the `todo` template.

## Vetrina style

A vetrina is one public page that makes one promise and asks for one action. Compose it from
the components already in `src/components/`, top to bottom:

1. `page-hero` — one promise and one primary call to action; every other link on the page is `variant="outline"`.
2. Three to five `feature-card` — one capability each, one sentence, no second link.
3. Proof — a `project-card` (a shipped example) or a small set of real numbers; never invented logos.
4. `cta-band` — the same primary action again, for the reader who reached the bottom.
5. `site-footer` — contact, legal and locale.

What the template already enforces:

- **One primary action per screen.** Everything else is `variant="outline"`; nothing competes with the accent.
- **Type and spacing come from the role tokens** in `src/styles.css`; never a colour, radius or shadow literal. `DESIGN.md` names the roles, and `section-heading` renders each section's eyebrow and title.
- **A public route is declared twice**: a literal `<Route path="/" …>` in `src/app.tsx` and the same path in the prerender allowlist in `vite.config.ts` (D-202/D-092 — the analyzer reads `app.tsx` statically, so the route must be a literal). `vite build` then emits real HTML for it, and the SPA shell stays the fallback for every other route.
- **A form that must persist needs a backend.** `src/pages/contact.tsx` validates and confirms locally on purpose; storing submissions or sending anything needs a server route, which is the full-stack shape.
- **Copy goes through `t()`**, keys in `locales/en.json` and `locales/it.json` with exact parity.

## Docs organization

Two different things are called "docs"; keep them apart.

- **Project docs** — `docs/ARCHITECTURE.md` (how the app is put together), `docs/AUTH.md` (roles, permissions, the auth surface), `docs/DECISIONS.md` (the choices this app made and why) — plus `DESIGN.md` (the look) and `README.md` (how to run it). The reader is whoever maintains the app, or the assistant. The full-stack templates ship the three `docs/` files; a static project has none until it grows a backend.
- **Content docs** — Markdown/MDX pages under `src/content/docs/`, rendered to the site's visitors by the docs-site template. They are the product, not the manual: a page there is a page of the app. Each page opens with a frontmatter block (`title`, `description`, `order`), and its route, sidebar entry, pager link and table of contents all derive from the file tree in `src/lib/docs.ts` — adding a file needs no React edit.

A project can have both: the docs site that later grows a backend keeps `src/content/docs/` for its visitors and gains `docs/` for its maintainers, and a full-stack app that wants a help section adds `src/content/docs/` beside its `docs/`. The rule of thumb: a developer or the assistant reads a project doc; an end user reads a content doc.

## Growing into another shape

| From → to                       | Minimum steps                                                                                                                        | Files                                                                                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App + public landing            | make the landing the `/` route; keep the app routes where they are, behind the session guard; declare `/` in the prerender allowlist | `src/pages/home.tsx` (new), `src/app.tsx` (the literal `<Route path="/">`), `vite.config.ts` (add `prerender({ routes: ["/"] })` from `@facilis.dev/nitro/prerender`)                      |
| App + docs section              | add the content pipeline and the catch-all route, then declare the content pages                                                     | `src/lib/docs.ts`, `src/lib/frontmatter.ts`, `src/lib/markdown.ts`, `src/pages/catch-all.tsx`, `src/content/docs/**`, `src/app.tsx`, `vite.config.ts` — copied from the docs-site template |
| Showcase + a form that persists | a static form cannot store anything: take the full-stack shape (config, schema, auth), or post to a service you run                  | `facilis.config.ts`, `db/schema.ts`, `server/routes/api/<resource>/index.post.ts`, `src/pages/contact.tsx`                                                                                 |
| Docs site + a backend           | not supported by the docs-site template: port the content pipeline into the full-stack shape                                         | `facilis.config.ts`, the auth surface, `src/lib/docs.ts`, `src/pages/catch-all.tsx`, `vite.config.ts`                                                                                      |
| Starter → anything              | do not assemble it by hand: create the project from the template that already has the shape (New project in the IDE)                 | —                                                                                                                                                                                          |

## Tips and tricks

- **One feature per request.** Every assistant turn is one checkpoint of the working tree (D-181); a request that spans three features gives one checkpoint you cannot split.
- **`Undo this turn`** reverts the last turn's file writes, instead of re-prompting with "no, not like that" (chat panel, D-181).
- **State the screen's shape before asking** — a new page or a section of an existing one; otherwise the assistant spends a turn on one closed question (D-186).
- **Run and Preview after each turn.** Run installs (`npm install`) and starts `npm run dev`; the preview reloads on what the turn changed.
- **A failed run is diagnosed in the Activity trace**, not by re-running: the trace lists the runs, the model calls and the tool that failed.
- **Ask for the doc with the change.** A non-trivial change updates `DESIGN.md`, `docs/ARCHITECTURE.md` or `docs/AUTH.md` in the same turn; leaving it for later is how the docs go stale.
- **Style lives in the tokens.** `src/styles.css` holds the roles and `DESIGN.md` names them; a component names a role, never a hex value (D-185).
- **Every user-facing string is a `t()` key** in `locales/en.json` (and `it.json`, exact parity), including toasts and empty states (D-043).
