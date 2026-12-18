# vendor/ — the pinned Vivari fork (git submodule)

`vendor/vivari/` is a git submodule of **our fork**,
[`github.com/kele23/vivari`](https://github.com/kele23/vivari) (MIT; upstream
[maitrungduc1410/vivari](https://github.com/maitrungduc1410/vivari)), pinned in `.gitmodules`
(`branch = facilis/main`; the pin itself is the gitlink commit, so a checkout is reproducible).

Why a fork and not the upstream tag (D-030): the IDE's kernel ships from `facilis/main`, the branch
this repository pins, and that branch is a **pure mirror** — `master` is `upstream/master` commit
for commit and `facilis/main` adds only the fork's `FORK.md` (its policy: a fork change is an
upstream PR, or it does not exist). Pinning the fork means the product, CI and the smoke harness all
execute the code this repo asserts, and the `backup/facilis-main-*` refs keep a previous pin's tip
reachable for a rollback. The **worktree is never edited**: a bump moves the gitlink to a fork
commit, so `git -C vendor/vivari status` stays clean by construction.

| Piece | Where |
|---|---|
| Our fork | `https://github.com/kele23/vivari` — `master` mirrors upstream, `facilis/main` is `master` + the fork's notes and is what we pin |
| Upstream releases | second remote `upstream` in the same clone: `git -C vendor/vivari fetch upstream --tags` |
| Branch map + workflow | `vendor/vivari/FORK.md` (in the fork) + this file |
| Facilis code that uses it | `packages/` (`@facilis.dev/*`) and `ide/` (fork of upstream `packages/studio`) |

## First checkout

```bash
git submodule update --init vendor/vivari   # or: --init --recursive
```

Without it, `vendor/vivari/` is empty and the IDE cannot typecheck or build (its
`@vivari/core` alias points into this tree).

## Update the engine

1. In the fork: `git fetch upstream --tags && git checkout master && git merge --ff-only
   upstream/master`, then `git checkout facilis/main && git reset --hard master` and re-commit its
   `FORK.md`, then push both. Nothing is merged downstream: the fork carries no code of its own, so
   `facilis/main` is always `master` plus that file (the fork's `FORK.md` policy).
2. Here:

```bash
git -C vendor/vivari fetch origin
git -C vendor/vivari checkout <facilis/main sha>   # never a branch head
git add vendor/vivari                              # only the gitlink changes
git commit -m "chore(vendor): bump vivari fork to <sha>"
```

`git status` shows a single changed pointer, not 500 files. Fetching upstream releases is the
fork's job; the pin never moves on its own. A fresh clone has the fork as `origin`, so add the
upstream remote once:

```bash
git -C vendor/vivari remote add upstream https://github.com/maitrungduc1410/vivari.git
git -C vendor/vivari fetch upstream --tags
```

## What the IDE consumes from here

- `packages/core` — aliased from source (`@vivari/core`), brings the kernel workers
- `packages/kernel-host`, `packages/runtime`, `packages/protocol` — runtime shims + vendored binaries
- `packages/{vfs,codec,crypto}` — Rust->Wasm crates; `pkg/` is built with `wasm-pack` (not
  committed upstream, not present in this sandbox)
- `scripts/`, `worker/`, `examples/basic` — available for later phases (asset vendoring, preview worker)

The full upstream tree is present (including upstream docs) because it is a real clone; our
gates ignore `vendor/` entirely.

## Sync checklist after a bump

1. `pnpm ide:smoke` — the engine is only green when the browser path is (the smoke creates the
   Facilis template directly; the former `TEMPLATE=Facilis` selector is no longer read); plus
   the `facilis.home` proxy smoke in [`docs/DEV.md`](../docs/DEV.md) when the proxy is part of
   the change.
2. `diff -r vendor/vivari/packages/studio ide` — the only differences must be the IDE patch
   set documented in [`ide/README.md`](../ide/README.md#local-modifications-vs-upstream-the-complete-patch-set).
3. When `packages/studio/public/sw.js` changed, run upstream's Service Worker gates against
   **the IDE's** copy, because that is the one that ships: overlay it on the submodule's file,
   run `node scripts/spike-sw-routing.mjs`, `spike-sw-multitab.mjs`,
   `spike-sw-isolation-policy.mjs` and `spike-sw-nested-tunnel.mjs` from
   `vendor/vivari`, then restore the submodule copy
   (`git -C vendor/vivari checkout -- packages/studio/public/sw.js`).
4. From the repo root: `pnpm lint && pnpm typecheck && pnpm test && pnpm build` (rebuild the
   Wasm first with `pnpm ide:wasm` if the fork touched a Rust crate).
5. Update the pinned commit here and in `ide/README.md`.

## Verification (2026-12-18, pin `aef6582` / `facilis/main` = upstream v1.14.1 + the fork's notes)

The pin moves from `c1a3d74` (`v1.14.0-1-gc1a3d74`) to `aef6582` (`v1.14.1-3-gaef6582`). The window carries upstream v1.14.1 — the ESM late-import-binding fixes and the bun-build template/shell diff fix — and the fork's `1019979`, which fixes the `OutputStream` type for Node 26 ([kele23/vivari#8](https://github.com/kele23/vivari/issues/8)), plus the fork's notes. No Rust crate changed and `packages/studio/public/sw.js` is unchanged, so the Wasm artifacts and the preview Service Worker stay as they are. The only upstream studio file touched is `packages/studio/src/vv/templates.ts`, which the IDE does not carry (Facilis owns its template system).

Downstream, `@types/node` moves to 26.6.12 (the Node 26 type surface was blocked by the `OutputStream` error on the previous pin) and the keyboard smoke waits for the Explorer's child rows before pressing ArrowDown (the async readdir raced the key press). D-20261218-vendor-pin-v1-14-1-and-node-26-types records the change.

| Check | Result |
|---|---|
| `git submodule status` | clean at `aef6582…` (`v1.14.1-3-gaef6582`), no worktree edits |
| `pnpm lint` | 0 errors; file-length, theme, decision and gate-coverage gates OK |
| `pnpm typecheck` | 30/30 tasks with `@types/node` 26.6.12 |
| `pnpm test` | 30/30 tasks |
| `pnpm build` | 18/18 tasks |
| `pnpm ide:smoke` | **PASSED**: all suites, preview painted in 194.8 s, no page/console errors or failed requests |
| preview SW | unchanged upstream between the pins; no IDE re-sync needed |

## Verification (2026-12-10, pin `c1a3d74` / `facilis/main` = upstream v1.14.0 + the fork's notes)

The pin moves from `23c9fcf` (`v1.3.11-23`) to `c1a3d74` (`v1.14.0-1-gc1a3d74`): 106 commits and
twelve upstream releases (v1.4.0 … v1.14.0). The fork was realigned around upstream for the last
time: `master` is now `upstream/master` commit for commit and `facilis/main` adds only its
`FORK.md`, so there is no downstream delta left to carry. The scoped boot restore (#100), the OPFS
mirror lane (#101), the debugger's SSR eval seam (#102) and the host-Node note (#103) are upstream
releases now. So is the `.env` fix the IDE reported as issue #7: #91 (v1.13.0) gives
`node:util.parseEnv` its binding, adds `process.loadEnvFile()` and makes `node --env-file` use the
same parser, so a project `.env` no longer kills the dev server (D-20261206 / O-022).

Two things changed downstream in the window:

- **`ide/public/sw.js`**: two upstream commits touch it. `dec672e` keeps a 3xx `Location` that points
  at the guest's own root inside `/preview/<port>`; #99 (`79a6014`) gives the guest server the
  `Origin` a browser would send it, so a POST from the preview's own page is no longer refused as
  cross-site. The file was merged three-way so D-132's persisted routing, D-227's capped timeout and
  D-230's session replay stay.
- **`ide/src/vv/controller.ts`**: `deferRestoreRoots`/`deferCacheFiles`/`mirrorLane` moved into
  `BootOptions` (the fourth `boot()` argument) and the third is now `depCache`; a positional upgrade
  would have passed the project roots as the dependency-cache flag. The one-line fix also makes
  `?boot=-deferRestoreRoots` actually disable the deferral.

`v1.14.0` also fixes creating a name inside a deferred project that has not been opened yet
(`2593192`: a write, `O_CREAT`/`O_TRUNC`, a non-recursive `mkdir`, `symlink`, `link`, and a rename
onto a deferred directory). The IDE's scoped restore boots with Home's roots deferred, so that path
is its normal state, not an edge case.

No Rust crate changed between the pins (`packages/{vfs,codec,crypto}` are identical), so the Wasm
artifacts are the ones the pin builds.

| Check | Result |
|---|---|
| `git submodule status` | clean at `c1a3d74…` (`v1.14.0-1-gc1a3d74`), no worktree edits |
| `pnpm lint` | 0 errors / 492 pre-existing warnings; `check-file-length` OK (1408 files, 7 baseline entries); theme gate OK; 250 decisions |
| `pnpm typecheck` | 24/24 tasks |
| `pnpm test` | 24/24 tasks; the IDE suite run uncached: 309 files passed / 1 skipped, 2465 tests passed / 1 skipped |
| `pnpm build` | 15/15 tasks |
| `pnpm ide:smoke --only facilis` | **PASSED**: 33 checks, 0 failures; kernel online, project created, the preview painted in 85.4 s, health/manifest/OpenAPI/401/session/db checks green, no page or console errors, no failed requests |
| `node --check ide/public/sw.js` | OK; the diff to the new upstream `sw.js` is the documented patch set only |
| upstream SW spikes | routing 63, multitab 50, isolation-policy 38 and nested-tunnel 17 checks pass against the IDE copy |
| `.env` | `packages/runtime/node/**` is unchanged between the two pins, so the previous end-to-end proof (a project `.env` boots the dev server) still holds |

## Verification (2026-12-04, pin `23c9fcf` / `facilis/main` = upstream v1.3.11 + 23 fork commits)

The pin moves from `d2a8d52` (`v1.3.4-21`) to `23c9fcf` (`v1.3.11-23-g23c9fcf`): six upstream
releases (v1.3.5 … v1.3.11) plus the 23 fork commits on `facilis/main` (mirror lane, scoped
restore, cache replay, pnpm-env isolation, the SSR-eval debug seam, the fork docs). No Rust
crate changed between the pins, so the Wasm artifacts are the ones this pin builds.

Most of the window is the preview Service Worker, and the IDE ships its **own** copy of it
(`ide/public/sw.js`), so the seven upstream SW commits had to be replayed into it — #142/#147
ported only v1.3.5's `X-Frame-Options` hunk, and the pin was already stale when that merged: a
frame inside a preview can use the ws/SSE tunnel (`a202b8d`), a preview's root-path navigation
stays in the preview (`dd0006a`, 307 so a form POST keeps its method and body) and a root-path
frame the app opens is served by its own tab (`7599cee`), the #57/#58/#59 follow-ups
(`ce6f38f`), HMR on untagged wildcard hosts (`bb79d05`), a request from a window with no
kernel routed to the kernel's window (`ca23a90`) and kernel hosts remembered across a Service
Worker restart (`e23177d`). The copy was merged three-way (old upstream / new upstream / IDE
copy) so the local patches survived: D-132's persisted routing state, D-227's capped preview
timeout and D-230's session replay.

`e23177d` makes the kernel-host half of the persisted route upstream's own
(`https://vv.config/kernel-hosts`), so the D-132 blob keeps only the frame→tab map, the token
map and the per-tab keep-prefix sets; two copies of the same state would race on restore.

Runtime fixes in the window: `http.Server.close()` closes its connections (`02e7b47`), a fresh
connection stays active (`8aa959d`), one server per address family per port (`640a232`), OPFS
reapplies the manifest's `mode` on restore (`4e033c8`), and Nuxt 4 graduates upstream
(`f8d22b8`) — upstream's template catalog, which the IDE does not carry (D-051).

| Check | Result |
|---|---|
| `git submodule status` | clean at `23c9fcf…` (`v1.3.11-23-g23c9fcf`), no worktree edits |
| fork SW gates on the IDE copy (overlay) | `spike-sw-routing`, `spike-sw-multitab`, `spike-sw-isolation-policy` and the new `spike-sw-nested-tunnel` all PASS |
| `pnpm lint` | 0 errors / 491 pre-existing warnings; `check-file-length` OK (1387 files, 7 baseline entries); theme and decisions gates OK |
| `pnpm typecheck` | 24/24 tasks |
| `pnpm test` | all workspace tasks green; IDE suite 309 files / 2477 tests (1 skipped), scripts suite 85 tests |
| `pnpm build` | 15/15 tasks |
| `pnpm ide:smoke` | 205 checks, 1 failure: `data explorer: preview dev server serving`. The preview frame parks on D-227's four-retry page while the in-VM dev server boots after the A12 reboot, and that check's fixed 120 s wait expires first — every later preview check in the same run passes (release preview, schema through the preview proxy, HMR). **Reproduced at the previous pin on `main` on the same host, same check, same point**, so it is the host's latency, not this pin |
| `pnpm ide:smoke:multitab` | 86/86 checks pass (per-tab routing across reloads, one-project-per-tab Web Lock, scoped OPFS restore, deferred cache replay, registry merge, prerender); the run then aborts on its closing full-page screenshot — CDP `Page.captureScreenshot` timed out — after the last check |

## Verification (2026-11-20, pin `d2a8d52` / `facilis/main` = upstream v1.3.4 + 1 post-release commit + 20 fork commits)

The pin moves from `daceb39` (`v1.3.1-19`) to `d2a8d52` (`v1.3.4-21-gd2a8d52`): the fork's
2026-11-20 realignment onto upstream `9372e5e` — v1.3.2 (manifest-report rules extracted into
`packages/core/manifest-report.js`), v1.3.3 (a UNIX-socket file stays in place while its server
listens; COEP/CORP headers on the preview token redirect; `probe-xpipe` in CI), v1.3.4 (`file:`
URLs with a query/hash get their own module; web streams get Node's closed-promise semantics)
and the post-release `spike-web-globals` Node 22 fix. The fork history was rewritten, so the old
pin is no longer an ancestor of `facilis/main` (it survives as the fork's local backup ref):
the bump is a deliberate checkout of the new sha, not a merge. The 19 fork-only commits replayed
byte-identical (mirror lane, `deferRestoreRoots`/`deferCacheFiles`, pnpm-env isolation); the
20th is the fork's realignment record. No contract change downstream.

The only `packages/studio` change between the pins is `public/sw.js` (+15/−1): the preview
token redirect is now a 302 carrying `Cross-Origin-Embedder-Policy: require-corp` /
`Cross-Origin-Resource-Policy: same-origin` instead of `Response.redirect()` (the WebKit
blank-preview fix). `ide/public/sw.js` was synced with that change and keeps the D-132 persisted
preview-routing patch — the diff was reviewed against both pins. The D-037 deferred-cache
hydration gate in `packages/core/src/workers/fs-worker.ts` is byte-identical between the pins,
the fork-only `BootOptions` surface (`deferRestoreRoots`, `deferCacheFiles`, `mirrorLane`) is
intact, and the IDE still boots with `mirrorLane: true` (D-188). No Rust crate changed, but
`pnpm ide:wasm` was re-run with `--force` per `docs/DEV.md` after the bump; the packers did not
change either, so the npm 12.2.1 / pnpm 11.28.9 lockstep (D-032/D-180) is untouched.

| Check | Result |
|---|---|
| `git submodule status` | clean at `d2a8d52…` (`v1.3.4-21-gd2a8d52`), no worktree edits |
| `pnpm lint` | 0 errors / 331 pre-existing warnings; `check-file-length` OK (931 files, 9 baseline entries); theme gate OK |
| `pnpm typecheck` | 21/21 tasks |
| `pnpm test` | 21/21 tasks + 23 script tests; the IDE suite: 179 files / 1505 tests, 1 skipped |
| `pnpm build` | 13/13 tasks |
| `pnpm ide:smoke` | **green**, 87 checks / 0 failures: boot, create, install, preview paint, health/manifest/OpenAPI/401/session/db roundtrip with **0 manifest warnings**, IntelliSense, A8/A10/A12, write, chat, panels, local-package install. The known reds recorded at the previous pin did not recur |
| `pnpm ide:smoke:multitab` | **green**, 53/53: per-tab preview routing across reloads (the D-132/#4 class), one-project-per-tab Web Lock, scoped OPFS restore, deferred cache hydration, read-merge-write registry |

## Verification (2026-11-15, pin `daceb39` / `facilis/main` = upstream v1.3.1 + 19 fork commits)

The pin moves from v1.3.0 (`0a1eea1`) to `v1.3.1-19-gdaceb39`: upstream's v1.3.1 release
(PR #41) plus the fork's **mirror lane** — an opt-in `BootOptions.mirrorLane` where the FS worker
appends persisted file bodies to one journal in a dedicated worker
(`packages/core/src/workers/mirror-worker.js` → `packages/kernel-host/mirror-lane.js`), holds the
`vv-vfs-journal` Web Lock, fsyncs once per drain and rebuilds the per-path OPFS files. The fork
also fixes `packages/runtime/esm.js`'s specifier scan (a comment inside `export { … } from`, which
parse5 8.1 writes, made those bindings `undefined`). The IDE now boots with `mirrorLane: true`
(D-188 in the superproject), so the browser checks below exercise the lane.

Nothing downstream needed porting: `packages/studio` did not change between the pins, so
`ide/public/sw.js` keeps only the documented D-132 patch, and no Rust crate changed, so the
`pkg/` Wasm artifacts were reused rather than rebuilt (`pnpm ide:wasm` not run). The packers
behind `pnpm ide:assets` did not change either, so that script was not re-run.

| Check | Result |
|---|---|
| `git submodule status` | clean at `daceb39…` (`v1.3.1-19-gdaceb39`), no worktree edits, no extra branches or remotes |
| `pnpm lint` | 0 errors / 328 pre-existing warnings; `check-file-length` OK (900 files, 9 baseline entries); theme gate OK |
| `pnpm typecheck` | 21/21 tasks |
| `pnpm test` | 21/21 tasks; the IDE suite run uncached: 166 files / 1396 tests, 1 skipped |
| `pnpm build` | 13/13 tasks |
| `TEMPLATE=Facilis pnpm ide:smoke` | **1 red, the known one**: `facilis manifest warnings 0` (4 warnings from the published `@facilis.dev/*` version skew, red at the previous pin too). 84 checks green: boot, create, install, preview paint, health/manifest/OpenAPI/401/session/db roundtrip, IntelliSense, A8/A9/A10/A12, write, chat apply+undo, panels, project graph |
| `pnpm ide:smoke:multitab` | **45 pass, the same 6 stale-template reds**: every red is a `/Vite \+ React/` or `/Vite \+ Vue/` content assertion (plus the beta `package.json` `"vue"` check) that still expects the upstream template catalog deleted in D-051; previews now render the Facilis login page. The routing, Web-Lock, OPFS-reload and one-project-per-tab checks around them pass |
| the lane is live | headless Chrome against the dev server: `navigator.locks.query()` holds `vv-vfs-journal`, OPFS carries `vv-vfs/{manifest.json,journal.wal,files}`, and no `[opfs] mirror lane unavailable` line appears — i.e. the tab took the lane instead of falling back |

## Verification (2026-11-13, pin `0a1eea1` / `facilis/main` = upstream v1.3.0 + 15 fork commits)

The pin realigns the fork onto upstream `v1.3.0` (`4fbb009`): pnpm 11 as the shipped package
manager, the SDK's `snapshot()`/`restore()`, terminal size, and the upstream PRs #29/#30/#31/#35
this repo asked for — #35 is the hostful `file:` URL recovery (fork issue #2), so the fork's own
recovery is now upstream's. The fork delta is otherwise unchanged: `deferRestoreRoots`/
`vv-restore-roots`, `deferCacheFiles`/`installDeferredHydration`, pnpm config kept out of the
base process env, the preview token routing and the merged OPFS index were all verified present
at the new pin. No Rust crate changed, so `pnpm ide:wasm` is not part of this bump (the Wasm
artifacts are the ones built for the previous pin).

Downstream, in this repo (D-180): `ide/public/vendor/pnpm-pack.bin` is rebuilt at **11.28.9**
(the first pin whose kernel runs it — `node:sqlite` plus the new `tls-http-egress.js`), and
`PNPM_VERSION` in `scripts/dev/vendor-assets.sh` must equal the pin in
`vendor/vivari/scripts/vendor-pnpm.mjs`, which now refuses a scratch tree left by another
version. npm stays **12.2.1** (D-032); upstream's packer stamps its own 10.9.2 into the header
while packing this repo's tree, so `scripts/dev/pack-version.mjs` reads/restamps the header and
the asset script rebuilds when it disagrees — the packer's "already present" guard would
otherwise preserve an old npm behind a raised `NPM_VERSION`. The Studio delta (terminal size)
is ported into `ide/src/vv/terminal-size.ts` + `terminal-session.ts`; `ide/public/sw.js` is not
re-synced (upstream `studio/public/sw.js` is byte-identical between the pins) and the upstream
`templates.ts` delta is moot (catalog deleted, D-051).

| Check | Result |
|---|---|
| `git submodule status` | clean at `0a1eea1…` (`v1.3.0-15-g0a1eea1`) |
| `pnpm ide:assets` | npm-pack restamped `12.2.1` (3.04 MB gz), pnpm-pack rebuilt `11.28.9` (4.82 MB gz), sqlite `864752` bytes |
| `pnpm lint` | 0 errors / 325 pre-existing warnings; `check-file-length` OK (876 files, 9 baseline entries); theme gate OK |
| `pnpm typecheck` | 21/21 tasks |
| `pnpm test` | 21/21 tasks (IDE 158 files / 1289 tests) |
| `pnpm build` | 13/13 tasks |
| `pnpm ide:smoke` | **3 red, the same 3 at the previous pin**: `facilis manifest warnings 0` (4 warnings from the published `@facilis.dev/*` version skew), plus one HMR 404 (`/src/app.tsx`) and its console error during the write step. Everything else green: boot, create, install, preview paint, health/manifest/OpenAPI/401/session/db roundtrip, IntelliSense, A8/A9/A10/A12, chat apply+undo |
| `pnpm ide:smoke:multitab` | **6 red, the identical list at the previous pin** (`main`, pin `e654919`, same machine): its React/Vue content assertions still expect the upstream template catalog deleted in D-051 — it creates Facilis projects, then compares them with "Vite + React"/Vue text. The routing, Web-Lock, OPFS-restore and one-project-per-tab assertions around them pass |
| `pnpm format:check` | 47 files, the identical set on `main` (pre-existing); every file touched here is Prettier-clean |

The two browser failures are not new and not pin-related: the same checks fail on `main` with the
previous pin in this environment (the manifest warnings come from the published packages being
older than the checkout's example, and the multitab content assertions are stale since D-051).
The kernel-dependent checks the bump could actually break — boot, npm install, preview, the HMR
write path, IntelliSense, the OPFS reboot and the db roundtrip — all pass.
## Verification (2026-10-31, pin `e654919` / `facilis/main` = upstream v1.2.0 + 19 fork commits)

The pin carries the hostful-`file:` recovery (fork issue
[#2](https://github.com/kele23/vivari/issues/2), fixed in the superproject's pin): if a browser
promotes the first path segment of `"file:" + absolutePath` to the URL **host** — Chromium
does on Windows, `url/url_parse_file.cc` treats it as a UNC path (`file:/home/…` becomes
`file://home/…`) — `fileURLToPath` (and `Bun.fileURLToPath`, and `Bun.file(URL)` through
the same rule) now returns the absolute path the URL meant instead of throwing
`ERR_INVALID_FILE_URL_HOST`. Three-slash URLs, `localhost` and the non-file-scheme error are
unchanged; a real UNC URL maps to `/server/share` rather than throwing, the one deliberate
deviation from Node, recorded in the fork's `FORK.md`. It has no branch yet and waits for the
re-opened upstream `fix/file-url-host-v2` PR. Downstream, this is what let `@facilis.dev/db` go
back to the plain PGlite constructor: the artifact hand-off and the one-boot
`fileURLToPath` shim are gone, and the database locates its own `.data`/`.wasm` again.

| Check | Result |
|---|---|
| `git submodule status` | clean at `e654919…` (`v1.1.5-23-ge654919`) |
| `node vendor/vivari/scripts/spike-esm.mjs` | PASS, including the `[url]` section: a Chrome/Windows-style hostful URL comes back as `/home/user/projects/app/x.js` (spaces/unicode too), `file:/home` comes back as `/home`, a three-slash URL and `localhost` are unchanged, a non-file scheme still throws |
| `pnpm --filter @facilis.dev/db test` | 30/30 (the three shim tests went with the shim) |
| `TEMPLATE=Facilis pnpm ide:smoke` | **PASSED**, `failures: []`: create, install, preview, the framework contract (health, manifest 0 warnings, OpenAPI `x-db-tables`, todos 401, session), IntelliSense, A8/A9/A10/A12, and **`facilisDbInsert`/`facilisDbQuery` = ok with the plain PGlite constructor** — i.e. the database booted through the runtime's recovery, not through a workaround |
| `pnpm ide:smoke` (React template) | **PASSED** (create, install, preview, contract, IntelliSense, A8/A9/A10/A12) |
| `pnpm lint && pnpm typecheck --force && pnpm test --concurrency=1 && pnpm build` + `pnpm format:check` + `node scripts/check-file-length.mjs` | green: 0 lint errors / 109 warnings, 13/13 typecheck, 12/12 test, 8/8 build, Prettier clean, 241 files under the 300-line limit |

## Verification (2026-10-31, pin `97d90ab` / `facilis/main` = upstream v1.2.0 + 15 fork commits)

The pin moves the base from `v1.1.5` to the `v1.2.0` tag (`9c87dec`): upstream's
`node:sqlite` now runs on the Wasm engine `bun:sqlite` already ships, with real SQLite file
locks adjudicated by a table in the File System Worker (`OP_FILE_LOCK` in
`packages/protocol` + `packages/kernel-host/file-locks.js`), because pnpm 11's store index is
a SQLite database opened by concurrent worker threads. `packages/{studio,vfs,codec,crypto}`
are unchanged — the vendored assets (npm 12.2.1, the Wasm builds from `pnpm ide:wasm`) do not
move — while `packages/{runtime,protocol,core,kernel-host}` do. The realignment also reverts
the fork-only `e2f4246` (template binary assets fetched by the kernel), so the superproject
moved the Facilis tarballs to the create message's `files` (`ide/src/facilis/project-assets.ts`,
D-032).
The fork delta is replayed on the tag with one new fix: `9184ee5` builds
`import.meta.url` from an absolute module id, so a relative id can no longer become the URL's
**host** (`file://home/…` → `/user/…`, the PGlite ENOENT of D-039), and `fileURLToPath`
now applies Node's posix rules, throwing `ERR_INVALID_FILE_URL_HOST` instead of converting a
hostful URL into a plausible wrong path; `36c9714` applies the same rule to
`Bun.pathToFileURL` and the debugger's script URLs. That is fork issue kele23/vivari#1,
proposed upstream as PR #31. The CJS load in `@facilis.dev/db` stays: the vendor's in-VM
database rule also forbids a non-entry ESM import of a top-level-await dependency (D-039).

| Check | Result |
|---|---|
| `git submodule status` | clean at `97d90ab…` (`v1.1.5-19-g97d90ab`; the `v1.2.0` tag is not in the local tag list) |
| `node vendor/vivari/scripts/spike-esm.mjs` | PASS, including the four "relative module id must not become import.meta.url's host" checks and the host rejection in `fileURLToPath` |
| `TEMPLATE=Facilis pnpm ide:smoke` | **PASSED**, 57/57: create, install, preview, the framework contract, IntelliSense, A8/A9/A10/A12, and `facilisAuth`/`facilisDbInsert`/`facilisDbQuery` = ok on the new engine. The create request carries the Facilis tarball bytes now, because the kernel no longer fetches `manifest.assets`. |
| `pnpm lint && pnpm typecheck --force && pnpm test --concurrency=1 && pnpm build` | green: 0 lint errors / 109 warnings, 13/13 typecheck, 12/12 test, 8/8 build, `node scripts/check-file-length.mjs` OK (238 files) |
| `pnpm ide:smoke` (React template) | **PASSED**, 18/18 (create, install, preview, contract, IntelliSense, A8/A9/A10/A12) on the new engine |
| `diff -r vendor/vivari/packages/studio ide` | unchanged by the bump: `packages/studio` is identical at both pins, so only the documented IDE patch set shows |

## Verification (2026-10-31, pin `8754dd5` / `facilis/main` = upstream v1.1.5 + 8 fork commits)

All five fixes we had proposed were merged upstream on 2026-10-31 (#19–#23) and released as
`v1.1.5` (`2f461da`), together with the maintainer's follow-ups that closed the review: the
resolver spike, builtin-only `node:` and `pathToFileURL` escaping, the OPFS drain rules in the
docs, the index batch/lock fixes with `spike-opfs-multitab.mjs`, and the per-boot preview
**kernel token** with `spike-sw-multitab.mjs` (Chrome sends an empty `clientId` on a frame's
first navigation; the SW records the token's tab and redirects the token away). The pin drops
the five merged commits — the upstream versions are the base — and replays the eight
Facilis-only ones on top: template binary assets, npm 12.2.1, version-aware pack rebuilds,
pnpm's config out of the base env, scoped boot restore (D-036), cache-body replay (D-037), the
ESM→CJS comment fix, and `hydrate()` under the manifest lock.

The IDE side moved with it: `ide/public/sw.js` is the new upstream worker mirrored through our
Prettier/lint, and two places that build or parse preview URLs had to learn the token —
`ide/src/vv/preview-url.ts` (same-origin pop-outs carry it; the address bar strips it) and
`manifestBaseUrl` in `ide/src/facilis/manifest-client.ts` (a base URL must drop `?`/`#`, or
`/__facilis/manifest/revision` lands inside the token's query string and A9 read `null`).

| Check | Result |
|---|---|
| `git submodule status` | clean at `8754dd5…` (`v1.1.5-8-g8754dd5`) |
| fork offline tier (`node scripts/run-spikes.mjs --offline`) | 28/31 passed, 32 skipped for the missing Wasm build; `python-offline`, `template-syntax` and `clean-checkout` fail identically on a pristine `2f461da` worktree, so they are this sandbox (host pip version, Node's JSX parser), not the pin |
| `pnpm ide:smoke:multitab` | **PASSED** (44 checks): both tabs' previews and reloads stay on their own kernel through the token; idle tab keeps 415 cache files deferred (`deferred` 435, 28 files / 122 KB in the VFS) |
| `TEMPLATE=Facilis pnpm ide:smoke` | **PASSED**: install, preview, contract, IntelliSense, A8 write/HMR, A9 applyPatch (revision now refreshes: `207f3ef…` → `60ce45c…`), A10 git, A12 reboot restores from OPFS |
| `pnpm lint && pnpm typecheck && pnpm test && pnpm build` + `prettier --check .` | green |

## Verification (2026-10-30, pin `4b7be67` / `facilis/main` = upstream v1.1.4 + 12 fork commits)

The pin adds one commit: the ESM→CJS transpiler advances over whitespace **and comments**
between `export` and the declaration it prefixes (`skipSpaceAndComments` in
`packages/runtime/esm.js`). zod v4's build emits `export /*@__NO_SIDE_EFFECTS__*/ function`;
the scanner skipped only whitespace, read the comment's `/` as "not an export form", left the
keyword in the CJS body, and every Nitro route importing zod died in-VM with `Unexpected token
'export' (while compiling …/zod/v4/core/core.js [esm])` — the AsyncFunction retry could not help,
because the transpiled source still contained the keyword. Found by the Facilis probe's new
database roundtrip (the first app code to import zod from a server route inside the
WebContainer); regression case in `vendor/vivari/scripts/spike-esm.mjs`, changeset
`brave-exports-strip`.

| Check | Result |
|---|---|
| `node vendor/vivari/scripts/spike-esm.mjs` | PASS, including the new comment-between-tokens case |
| `TEMPLATE=Facilis pnpm ide:smoke` | **green**, 57/57: the probe registers, logs in, inserts a todo through the authorized handler and reads it back |
| `git submodule status` | clean at `4b7be67…` (`v1.1.4-12-g4b7be67`) |

## Verification (2026-10-30, pin `c83c08f` / `facilis/main` = upstream v1.1.4 + 11 fork commits)

The pin adds one commit: package-manager cache **bodies** are replayed on first read
(`BootOptions.deferCacheFiles`, D-037 in the superproject). The sections below still describe
the pins before it.

| Check | Result |
|---|---|
| `git submodule status` | clean at `c83c08f…` (`v1.1.4-11-gc83c08f`) |
| `pnpm ide:smoke:multitab` | **green**, 44 checks: an idle tab defers **413 cache files** and carries 28 files / 122 KB of VFS instead of the cache; a deferred cache file is replayed on demand (VFS 28→29 files, its real size and bytes); a reloaded project still restores its tree |
| `TEMPLATE=Facilis pnpm ide:smoke` | **green**: cold install, preview paint, the framework contract, IntelliSense and A8/A9/A10/A12 pass (A12's reboot restores the project tree from OPFS) |

Warm-install evidence (not a gate): fresh origin, one react install (297 cache files) — cold
install 27.9 s; a reload boots in 1.16 s with a 27 MB VFS (127 MB with the cache resident); a
later `rm -rf node_modules && npm install` replays 73 of the 297 cache files (297 → 224 deferred)
in 8.5 s. A project whose `node_modules` comes from the dependency cache reads no package cache.
## Verification (2026-10-30, pin `3376ba1` / `facilis/main` = upstream v1.1.4 + 10 fork commits)

This pin adds one commit: the OPFS boot restore is **scoped**. `BootOptions.deferRestoreRoots`
names project roots whose entries stay in the mirror (indexed, not replayed); `vv-restore-roots`
replays one when the embedder opens that project, so a tab carries the projects it opened
instead of every project on the origin (D-036 in the superproject). The section below still
describes the base verification of the nine commits before it.

| Check | Result |
|---|---|
| `git submodule status` | clean at `3376ba1…` (`v1.1.4-10-g3376ba1`) |
| `pnpm ide:smoke:multitab` | **green**, 41 checks (D-033 + D-035 + D-036) |
| `TEMPLATE=Facilis pnpm ide:smoke` | **green** in 126 s: the project creates, installs, paints its preview, the framework contract and IntelliSense are clean and A8/A10/A12 pass — A12's reboot restores the project tree from OPFS through the scoped replay |

## Verification (2026-10-29, pin `a6d6aa5` / `facilis/main` = upstream v1.1.4 + 9 fork commits)

| Check | Result |
|---|---|
| `git submodule status` | clean at `a6d6aa5…` (`v1.1.4-9-ga6d6aa5`: v1.1.4 + ESM-only targets, OPFS mirror priority, `import.meta.resolve`, template binary assets, npm 12.2.1, version-aware pack rebuild, OPFS index merge across tabs, per-kernel preview routing, pnpm config out of the base env) |
| `pnpm ide:smoke` (React template) | **green** on the new engine |
| `TEMPLATE=Facilis pnpm ide:smoke` | **green**, A12 and the OPFS probe pass as normal checks (the mirror-priority fix is carried by the pin, D-030), no known issues; the project's `git status` lists `scripts/vendor-paths.cjs`, so the install ran through the resolver |
| `TEMPLATE=Facilis` smoke against `https://facilis.home/` | **green**, preview painted in 114 s with the pin served through the proxy (the dev server was restarted so the bundled artifacts are the new engine) |
| `pnpm ide:smoke:multitab` | **green**, all 27 checks (D-033) |
| `diff -r vendor/vivari/packages/studio ide` | only the documented IDE patch set |
| Root gates (lint / typecheck / test / build / format / file-length) | pass; `vendor/` excluded, the IDE is a workspace member and included |
| IDE typecheck | `tsc -p tsconfig.app.json --noEmit` with repo TypeScript 7 + `strict`, exit 0 |
| IDE lint | root oxlint/Prettier config, 0 errors |
| IDE dev server | `vite dev` ready ~220 ms; `/` 200, `/src/main.tsx` 200, COOP/COEP present |
| IDE production build | **blocked** on the missing Rust->Wasm `packages/{vfs,codec,crypto}/pkg` in this sandbox |
