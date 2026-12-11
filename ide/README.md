# Facilis IDE

The Facilis IDE is the browser IDE for Facilis: a VS Code-style app that runs a generated
Facilis project inside a WebContainer, where `vite dev` is the single dev server and
**Nitro v3 runs as a Vite plugin** (SPEC §10.6).

**It starts from the current Vivari Studio** — upstream `packages/studio` at tag `v1.1.2`
(commit `1f00a48c6d8009e7f369c1cf36959d61ad262b19`), imported in full — **and forks from
here.** The kernel is the [`vendor/vivari/`](../vendor/vivari) submodule of our Vivari fork,
pinned to `facilis/main` (upstream `v1.14.0` + the fork's notes; D-030): it is never edited
in the worktree, only bumped to a fork commit ([`vendor/README.md`](../vendor/README.md),
branch map in the fork's `FORK.md`).

**Branding (D-069, D-075).** The product presents itself as **facilis.dev** and points at
<https://facilis.dev>; the visible title in the title bar is the logo lockup (black and white,
see [`brand/`](../brand)), not a text string. The Vivari name stays only in the provenance and
attribution above, in the kernel's real package ids (`@vivari/core`, `vendor/vivari/**`) and in
the `__vv*` internals. Brand strings are catalogue entries (`app.name`), not JSX literals; the
preview Service Worker is the one synced file whose copy diverges (noted at the top of
`ide/public/sw.js`).

| | |
|---|---|
| Upstream repository | <https://github.com/maitrungduc1410/vivari> |
| Upstream tag / commit | `v1.1.2` / `1f00a48c6d8009e7f369c1cf36959d61ad262b19` (branch `master`, 2026-10-16) |
| App source | upstream `packages/studio/` |
| Kernel | our fork [`kele23/vivari`](https://github.com/kele23/vivari), pinned at `facilis/main` = upstream `v1.14.0` + the fork's notes (`c1a3d74`, D-030) |
| License | MIT — [`LICENSE`](./LICENSE) (Copyright (c) 2026 Duc Trung Mai and Vivari contributors); Facilis code is covered by the root [`LICENSE`](../LICENSE) |

## Layout

```
ide/                        # this app — the fork surface
├── src/                    # editor UI, IdeController (src/vv), panels
├── public/                 # static assets (SW, DevTools shims)
├── index.html
├── vite.config.ts          # COOP/COEP, Monaco/xterm/DevTools middleware, kernel aliases
├── tsconfig*.json          # strict TypeScript, repo config
└── package.json            # @facilis.dev/ide — a pnpm workspace member
```

## UI rules: dark mode + i18n (D-043)

- **Strings.** Everything user-facing goes through `t()` from `ide/src/i18n`; the text lives
  in `ide/src/i18n/en.ts` and `ide/src/i18n/it.ts` (partial Italian is fine — missing keys
  fall back to English). The runtime is `@facilis.dev/core/i18n` imported via its subpath, so the
  static SPA does not bundle the framework. `initI18n()` runs before the first render and sets
  `<html lang>`.
- **Themes.** A theme is a complete `[data-theme="…"]` block of role values in
  `index.css`; components only name roles (`bg-chrome`, `bg-editor`, `bg-panel`,
  `bg-brand`, `text-muted-foreground`, `bg-warning`, …). Raw palette colours are only for
  brand marks and scrims, with a comment. next-themes writes the attribute, the user picks
  Light / Dark / System in the command palette, and `ui-themes.ts` maps a theme to the
  appearance Monaco/xterm follow. Adding a theme = one CSS block + one registry entry (D-044).
- **Retrofit.** Upstream-inherited chrome is migrated file by file as it is touched; the
  checklist is [`I18N.md`](./I18N.md). New UI (ChatPanel and the Phase 3 panels) lands
  compliant in its first commit, and `pnpm --filter @facilis.dev/ide test` enforces the catalogue
  parity.

## Project graph

The project graph tab (`src/components/ide/ProjectGraphPanel.tsx`) renders the one graph the
analyzer produces from the project (D-092): pages, routes, tables, views and workflows with
their edges. It is a Canvas2D map-and-lens surface (D-219): a domain overview with labelled
cross-domain ports, a drill-down detail with pages / routes / data / workflow swimlanes, a
cached layout and a pure camera transform, draggable nodes that snap to their column and a
saved viewport. Positions, viewport and notes persist under `.facilis/graph/` (D-126), and the
analyzer's facts are its only input.

The four in-place lenses — security, elevated, shared and unknown — highlight flagged nodes
without moving or hiding them (D-220): a banner, legend, count, per-domain badges and a
clickable answer list, with an explicit empty state. The same analyzer diagnostic codes feed
the drawer's per-node diagnosis callout, the on-demand rich card and the inspector. Every
user-facing string is an en/it `t()` key in `src/i18n/en-project-graph.ts` and
`it-project-graph.ts`; the surface is tracked in [`I18N.md`](./I18N.md).

## Repo conventions apply here

The IDE is a **workspace member** and is held to the same rules as the framework packages
(AGENTS.md): TypeScript **strict**, the repo **oxlint** config (`-c ../.oxlintrc.json`, the
upstream per-app config was removed), repo **Prettier** (print width 100 — the whole tree was
formatted once when the fork started), vitest tests, and the 300-line limit with one
exception described below. Gates: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`,
`pnpm format:check` from the repo root; per-package `pnpm --filter @facilis.dev/ide <script>`.

**300-line ratchet:** nine files inherited from upstream are above the limit
(`controller.ts` 2.5k and falling, five components, two session modules, `vite.config.ts`). They are recorded in [`scripts/file-length-baseline.json`](../scripts/file-length-baseline.json)
at their import size; the check is a ratchet — a listed file may shrink but not grow, entries
must be deleted once a file drops under 300 lines, and no new file may be added. Splitting them
(staring with `controller.ts`) is the Phase 2 refactor, in progress: each subsystem moves
into its own session module behind a small host interface (D-042). New IDE code obeys 300 lines
immediately.

## Local modifications vs upstream (the complete patch set)

1. `package.json`: name `@facilis.dev/ide` (+ description), repo scripts (`build` = `tsc -b`,
   `build:app` = full `vite build`, `typecheck`, `lint`, `test`), tool versions from the repo
   catalog (TypeScript 7, oxlint, vitest); dropped upstream `bun.lock` and `.oxlintrc.json`.
2. `vite.config.ts`: `@vivari/core` alias -> `../vendor/vivari/packages/core/src/index.ts`;
   dev-server `fs.allow` widened to the repository root (the kernel lives outside this folder).
3. `tsconfig.app.json` / `tsconfig.node.json`: the same `@vivari/core` mapping and
   `"strict": true`.
4. Four deep imports in `src/vv/` (`project-import.ts`, `project-export.ts`,
   `python-language.ts`, `editor-python.ts`) point at
   `../../../vendor/vivari/packages/{kernel-host,runtime}`.
5. Formatting: the tree is formatted with the repo Prettier config (mechanical, no behaviour
   change). Keep it formatted; do not re-run upstream's formatter.
6. Nine files above 300 lines, recorded in the file-length baseline (see above).
7. **The upstream template catalog is gone** (D-051): `src/vv/templates.ts`,
   `src/vv/templates-lazy.ts`, `templateIcons.tsx` and the brand SVGs they bundled are
   deleted. The IDE creates Facilis projects only, through
   `src/vv/project-manifest.ts`, `src/facilis/template-loader.ts` and one Home dialog.
8. `public/sw.js`: carries the **per-kernel preview routing** (D-033), now upstream's own
   (upstream #23 + its follow-up, released in v1.1.5): a same-origin preview URL carries the
   kernel's per-boot token, the SW records the frame against that tab and redirects the token
   away, and the routing maps are pruned. The IDE serves its own copy of the upstream Service
   Worker, so a change there is made in `vendor/vivari/packages/studio/public/sw.js` first and
   mirrored here — keep the two in sync (the IDE copy is mirrored through the repo's Prettier,
   with `catch {}` and a `Set` for the isolation policies to satisfy our lint). The copy also
   carries three local patches that every upstream sync must re-apply, listed in its header:
   the D-132 persisted routing state, the D-227 capped preview timeout and the D-230 session
   replay.
9. **AI chat** (D-045…D-048): `src/ai/` is the Facilis AI layer — provider presets and a
   streaming client for the OpenAI-compatible and Anthropic protocols, prompt assembly for the PTC tool runtime (the only mode, D-101/D-103),
   the `AIResponse` parser, the diff used by the review card, and `ChatSession` behind a small
   `ChatHost` (one per controller, in `chat-host.ts`). `src/components/ide/ChatPanel.tsx` plus
   `ChatMessageView` / `ChatProposalView` / `ChatSettingsDialog` render it under the new
   `chat` activity view; the command palette gains "Open AI Chat". The message field streams
   into the bubble as the provider writes it (the JSON contract is unchanged), the review card
   warns about Node globals and server-only imports in client files, and a clean Apply can be
   undone from its before-images (D-047). A project can steer the assistant through a root
   `AGENTS.md` (opened/created from the chat header; preferences only, never an override of the
   rules or the response contract, D-048). The model never writes: Apply sends only the accepted
   patches through `src/facilis/apply-patch.ts`. The key is BYO, stored per origin in
   `localStorage` and sent only to the chosen provider; the dev-only `mock` provider exists
   only in `vite dev` and lets `pnpm ide:smoke` exercise the whole flow.
10. **Multi-tab** (D-033): Home's recent-project row moves to
   `src/components/ide/RecentProjectsRow.tsx` so it can grow an "Open in a new tab" action
   without pushing `Home.tsx` past its baseline; `src/vv/project-tabs.ts` +
   `src/vv/project-lock.ts` own the `?project=` bootstrap and the one-project-per-tab claim;
   `src/vv/project-registry.ts` read-merge-writes Home's recent list (a tab must not drop
   another tab's project) and `src/vv/project-name.ts` derives the label from the folder name
   (D-035); `IdeProvider` installs the tab modules and `TitleBar` gains a "New tab" button.
11. **The status bar owns the bottom panel** (D-124): the Console / Terminal / Ports panel
    starts closed and never opens itself — not on a run, not when a project opens. Its three
    surfaces are opened from chips at the right of the status bar
    (`src/components/ide/StatusBarRuntime.tsx`), which also carries the project's Run/Stop
    control; the panel's own tab strip is gone (`TerminalPanel.tsx`) and the title bar keeps
    only the sidebar/preview toggles plus a Run/Stop twin. `runProject` no longer opens the
    panel or focuses a terminal; a failed start is reported in the status bar and in the empty
    preview (`PreviewEmptyState.tsx`), and `stopRun` closes only the terminal a run created.
    The run terminal's bytes are also the dev-log source: `TerminalSession` keeps a bounded ring
    of what it renders (`src/vv/terminal-log.ts`) for the read-only `dev_logs` tool (#258, D-236),
    so a failed boot is explained from the server's own words rather than a Run round trip.

Everything else is byte-identical to upstream at the pinned commit (`diff -r` with
`vendor/vivari/packages/studio` shows exactly the files above).

## Running it

The IDE runs on the vendored kernel, so four gitignored build artifacts must exist first.
`docs/DEV.md` is the full guide (why each step exists, versions, troubleshooting); the short
version:

```bash
git submodule update --init vendor/vivari   # once, from the repo root
pnpm install                                # repo install links the IDE (workspace member)

pnpm ide:wasm        # Rust -> Wasm kernel: vendor/vivari/packages/{vfs,codec,crypto}/pkg
pnpm ide:assets      # ide/public/vendor/{npm,pnpm}-pack.bin + sqlite/sqlite3.wasm
# the browser is Chrome for Testing, downloaded by `pnpm install` (Puppeteer's postinstall)

pnpm ide:dev         # vite dev on 0.0.0.0:5173, COOP/COEP headers
pnpm ide:smoke             # headless acceptance: boot -> create React/TS project -> preview paints
pnpm ide:smoke:multitab    # two tabs, two projects, one kernel each (D-033)
```

Verified 2026-10-25 (historical, on the then-pinned Vite 7; the templates ship Vite 8 since
D-207): kernel online **572 ms**, project created, `npm install` inside the VM,
Vite dev server on 5173, preview painted **31 s** — 16/16 smoke checks green (screenshots and
`report.json` under `$FACILIS_TOOLING_DIR/smoke-artifacts/`). `build:app` (full `vite build`)
is not part of that pass yet.

**Several projects at once (D-033):** a browser tab is the unit — one project per tab, one
kernel per tab, the same project cannot be open twice. Opening a project is close-on-open
(D-035): `openFolder()` closes the tab's other roots first, so a tab never shows two projects,
and a project's label is its directory name — `projectName(rootPath)` is the only source for
the Explorer root, title bar, browser title and Home rows. A tab opened from another one
carries `?project=<rootPath>` and reopens (and runs) that project on reload; Home's rows and the
title bar open new tabs; the browser title uses the project's directory name so tabs are
distinguishable.
Measured on 16 cores with the old template pair (one React, one Vue — the smoke now creates
two Facilis projects): two tabs cost ~355 MB + ~362 MB of
worker memory and the second tab boots **+2.5-2.9 s** (it restores the shared tree); both dev
servers bind 5173 in their own VM, which is why the preview Service Worker routes per preview
frame rather than per port. `pnpm ide:smoke:multitab` is the acceptance run (~4 min).

**Vite version:** the templates ship **Vite 8** (`8.3.5` in the examples). The version comes
from the inlined example (`example-template.ts`), **not** from `src/facilis/project-files.ts`,
which holds no Vite pin; D-207 lifts the D-021 Vite 7 pin (the upstream catalog's pin went with
the catalog itself, D-051). The `@rolldown/binding-wasm32-wasi` entries stay so the wasm binding
resolves in the WebContainer, and a Vite bump lands only with a green `pnpm ide:smoke`.
Environment notes and the rest of the in-VM constraints: [`docs/DEV.md`](../docs/DEV.md).

## Where Facilis code goes

New Facilis panels and the `IdeController.applyPatch()` write path belong in new modules under
`ide/src/` (writes go through `kernel.writeFiles`, never OPFS directly — SPEC §10.3). Upstream
files are formatted/linted but not otherwise rewritten; forced edits go into the patch set above.

The AI chat lives in `ide/src/ai/` (D-045/D-046): pure modules with vitest files, plus a
`ChatSession` that talks to the editor only through `ChatHost` and to the model only through an
injected call — so the UI and the write path stay testable without a browser or a key. Everything
it writes goes through the same validated `applyPatch` path.

The Facilis module is `ide/src/facilis/`: the template that boots a real Facilis app in the
WebContainer (`facilis()` mounts Nitro + PGlite + `/__facilis/*`) and the only project the
IDE creates (D-051). The generated project **is the reference app `examples/todo-app`**
(D-062): `example-template.ts` inlines its client, server, schema, locales and configs at IDE
build time through `import.meta.glob(?raw)`, so the two cannot drift; `project-files.ts`
writes only what the IDE must own (the npm wrapper, a standalone `tsconfig.json`, the npm
hooks), and `template-overrides.ts` adds only the IDE's
own bits: the liveness `ping` route the write smoke edits, the HMR hint plus its footer
style, and the in-process Nitro runner. The framework probe is **not** in the project — 
`scripts/dev/smoke-facilis.mjs` drives the endpoints from the IDE page, so a user's starter
carries no test instrumentation. `template-loader.ts` keeps the payload lazy.

The generated project has **one config**, `facilis.config.ts`: its `nitro` section carries
the WebContainer constraint `devServer: { runner: "self" }` (Nitro's default node-worker
runner needs `worker_threads` and a file-URL `import.meta.resolve`, which the VM does not
provide), there is no `nitro.config.ts`, and `vite.config.ts` never imports Nitro (D-034).
The probe also drives a full database roundtrip — register, log in, `POST /api/todos`, read
the list back — and reports it to the smoke as `facilisDbInsert`/`facilisDbQuery`: PGlite,
the dev-boot schema reconcile and the authorized-handler stack only prove themselves inside the
VM, not in Node (migrations are retired, D-158/D-201). Its `package.json` pins `@types/react`/`@types/react-dom` 19.3.0 because Monaco's
TypeScript service only sees installed `@types/*.d.ts` — without them the editor reports
TS2307 on `react`. The generated project installs with **npm**
(D-032). The `@facilis.dev/*` packages are ordinary **registry dependencies**, installed from
npm at each package's own committed version (`packages/*/package.json`); the IDE build compiles
those versions into a per-package minimum and enforces it at boot — a project below it is
blocked with an explicit update (D-166, D-198). A dev build can instead vendor the workspace
packages locally into the project (D-196, `docs/DEV.md` §2); nothing is inlined as a tarball or
declared as a `file:` dependency in a release project, which stays installable outside the IDE.
The npm version is pinned in lockstep with the VM's Node — `NPM_VERSION` in
`scripts/dev/vendor-assets.sh` must equal the template's `packageManager`, and
`ide/src/facilis/package-manager.test.ts` enforces it. The constraints and the upstream bugs
behind them are recorded in `docs/DECISIONS.md` D-022…D-024, D-032, D-034 and summarized in
`docs/DEV.md` §6.
