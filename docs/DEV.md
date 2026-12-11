# Development environment

How to build, run and verify Facilis (including the browser IDE) on a bare machine.
Everything here is one command, reproducible, and needs **no root**.

**Status:** current (2026-11-24); this page is the only supported setup recipe.

The IDE runs the vendored Vivari kernel, which means three build artifacts that are
gitignored by upstream and therefore absent from a fresh checkout. `scripts/dev/` produces
them; this page is the contract for those scripts.

## TL;DR

```bash
git submodule update --init vendor/vivari   # once, from a clean clone
mise install                                # Node 26 (mise.toml + mise.lock, D-182)
pnpm install

pnpm ide:wasm          # Rust -> Wasm kernel (vendor/vivari/packages/{vfs,codec,crypto}/pkg)
pnpm ide:assets        # ide/public/vendor/{npm-pack.bin,pnpm-pack.bin,sqlite/sqlite3.wasm}
# the browser is Chromium from Playwright's cache: pnpm install downloads no browser

pnpm ide:dev          # vite dev on 0.0.0.0:5173 (reachable from another machine)
pnpm ide:smoke        # headless acceptance: boot -> create React/TS project -> preview paints
```

Everything is installed under `FACILIS_TOOLING_DIR` (default `/tmp/facilis-dev`), never in
the repository. Nothing under `vendor/` or `ide/public/vendor/` is ever committed.

A *production* build installs `@facilis.dev/*` from npm at each package's own committed
version — the IDE build reads `packages/*/package.json` and compiles a per-package minimum
(D-166, D-198; §9/§13). A *dev* build can instead install the workspace packages locally from
the IDE origin, without publishing (`FACILIS_IDE_LOCAL_PACKAGES=0` opts back into npm;
issue #41, D-196 — see §2 below).

## Why this page exists

The agent sandbox (and any minimal CI image) differs from a normal dev laptop; these are the
facts the scripts are written against, verified 2026-10-25 on Debian 13 trixie:

| Constraint | Consequence |
|---|---|
| uid 1000, no `sudo`; `apt-get install` impossible | the toolchain downloads prebuilt artifacts; the gates need a host where Chrome can actually run |
| `$HOME` not writable | rustup, cargo, zig, wasm-pack and fontconfig caches live in `FACILIS_TOOLING_DIR` |
| no `cc`/`ld`/`crt1.o` | Rust build scripts need a host linker -> self-contained Zig `cc` |
| no `xz`, no `python3` | Zig's `.tar.xz` is unpacked with a static busybox `xzcat` |
| no browser, no system fonts | Chromium comes from the `playwright` package's browser cache (`PLAYWRIGHT_BROWSERS_PATH`); fonts come from the host — with none, the UI renders zero-height text |
| network reachable: npm registry, crates.io, github.com releases, ziglang.org, deb.debian.org | every download below is pinned and cached, and skipped when present |
| `/tmp` writable, `/dev/shm` only 64 MB | the browser runs with `--disable-dev-shm-usage` |

## 1. Kernel Rust -> Wasm — `scripts/dev/build-kernel-wasm.sh`

The kernel's Web Workers import `vendor/vivari/packages/{vfs,codec,crypto}/pkg/vivari_*_bg.wasm`.
Upstream builds them with `wasm-pack`; we reproduce that pipeline without root.

| Step | Pinned artefact | Source |
|---|---|---|
| Rust toolchain | `stable` (rustc 1.99.1) + `wasm32-unknown-unknown` | <https://sh.rustup.rs> |
| Packer | wasm-pack 0.13.1 (musl, prebuilt) | GitHub release `rustwasm/wasm-pack` |
| Host linker (only if no `cc`) | Zig 0.17.0 | <https://ziglang.org/download/0.17.0/zig-x86_64-linux-0.17.0.tar.xz> |
| Bindgen | wasm-bindgen = the version in `vendor/vivari/packages/vfs/Cargo.lock` (0.2.126) | GitHub release `rustwasm/wasm-bindgen` |

`wasm-pack` cannot fetch `wasm-bindgen-cli` itself in this image (it falls back to
`cargo install`, which needs `ring`'s C build), so the script seeds the prebuilt binary into
`$WASM_PACK_CACHE/.wasm-bindgen-cargo-install-<version>/bin/` — the layout wasm-pack expects.

```bash
sh scripts/dev/build-kernel-wasm.sh            # or: pnpm ide:wasm
sh scripts/dev/build-kernel-wasm.sh --force    # after bumping the vendor submodule
FACILIS_TOOLING_DIR=/opt/facilis-dev sh scripts/dev/build-kernel-wasm.sh
```

Outputs (gitignored, in the read-only submodule — the only sanctioned write there):

| Crate | JS glue | Wasm |
|---|---|---|
| vfs | `vivari_vfs.js` 24 KB | `vivari_vfs_bg.wasm` 148 KB |
| codec | `vivari_codec.js` 10 KB | `vivari_codec_bg.wasm` 1.0 MB |
| crypto | `vivari_crypto.js` 37 KB | `vivari_crypto_bg.wasm` 794 KB |

Cost: ~2 min of downloads (Zig alone is 57 MB) + ~100 s of cargo builds on 16 cores.
Disk: ~3.5 GB with the per-crate target dirs (safe to delete `$FACILIS_TOOLING_DIR`).

## 2. Runtime assets the kernel fetches — `scripts/dev/vendor-assets.sh`

The kernel serves *real CLIs* inside the VM; their payloads are gitignored build artifacts
that upstream generates with `scripts/vendor-*.mjs` (which shell out to a host `npm` — absent
here, so the script extracts the published tarball instead).

| Asset | Content | Served as |
|---|---|---|
| `npm-pack.bin` | real npm 12.2.1 (3.04 MB gz), the project installer (D-032) | `/vendor/npm-pack.bin` |
| `pnpm-pack.bin` | real pnpm 11.28.9 (4.82 MB gz) — only for rolldown's wasm fallback, not a project manager (D-032/D-180) | `/vendor/pnpm-pack.bin` |
| `sqlite/sqlite3.wasm` | SQLite wasm (865 KB) | `/vendor/sqlite/sqlite3.wasm` |
| `tsgo-pack.bin` | the TypeScript 7 compiler (tsgo, ~11 MB gz) the `typecheck` tool spawns (D-230) — vendored only by `--compiler` / `--all`, i.e. by the deploy | `/vendor/tsgo-pack.bin` |

```bash
sh scripts/dev/vendor-assets.sh            # or: pnpm ide:assets
sh scripts/dev/vendor-assets.sh --compiler # + tsgo, the typecheck compiler (needs host npm)
sh scripts/dev/vendor-assets.sh --all      # + yarn, corepack, pyodide, ruff (and tsgo)
```

The generators write into `vendor/vivari/packages/studio/public/vendor` (gitignored, inside
the submodule); the script copies the results into `ide/public/vendor/` (also gitignored).

The deployed build vendors the compiler too (`pnpm ide:assets --compiler`): the IDE advertises
`typecheck` (D-230) and the kernel fetches `tsgo-pack.bin` lazily on the first `tsc` spawn, so a
missing asset is the tool failing on every call. A minimal dev checkout leaves it out and
`typecheck` reports `available: false` with a reason — never a false pass — while
`--compiler` adds it when a local session needs the call. The deploy asserts the asset before
upload and on the production URL, because a Pages SPA answers a missing `/vendor` file with its
HTML fallback under a 200.

The template's `@facilis.dev/*` dependencies are not packed or vendored locally in a
release build (D-166). Generated projects install with **npm** inside the WebContainer (D-032)
and the template declares every framework package at its own exact committed registry version:
the IDE build reads `packages/*/package.json` and pins each dependency to that package's
version (D-198), so `npm install` resolves them like React or Zod. The IDE no longer fetches
package bytes from its own origin into the create request, and a release project has no
`vendor/` directory and no `scripts/vendor-paths.cjs`.

The published manifest still exports `dist/`, not `src/`: the generated project's Vite config
is loaded with `--configLoader native`, and a native ESM loader refuses to strip types from
files under `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`); the config imports
`@facilis.dev/nitro/vite`, so that entry must be JS. `scripts/publish-packages.mjs` stages
exactly that manifest (`exports` resolve to `dist/*.js`, internal deps are pinned to each
target package's committed version), because publishing the workspace manifest directly is
not installable.

**Release path (production builds).** A deployed IDE installs `@facilis.dev/*` from npm at
each package's committed version (D-166, D-198). A change under `packages/**` reaches a
deployed project only through a published version: bump the version in the package manifest
in a PR, merge, and the deploy publishes exactly that version and rebuilds the IDE from the
same manifests. A project pinned below the built-in per-package minimum does not boot
silently — the IDE blocks and offers an explicit update (D-065/D-070).

**Dev local path (issue #41, D-196).** A dev build (`pnpm ide:dev`, `pnpm ide:smoke`) instead
installs the *workspace* packages from the IDE's own origin, so a `packages/**` change is
exercised in the WebContainer without publishing. The dev server serves the built packages at
`/__facilis/dev/packages/index.json` (plus each package's `dist/` and a rewritten
`package.json`); at create time the IDE copies them into the project VFS under
`vendor/facilis/<pkg>/` and pins `"@facilis.dev/<name>": "file:./vendor/facilis/<name>"`, with
internal deps rewritten to `file:../<sibling>`. The in-VM `npm install` then resolves the whole
closure locally — no `@facilis.dev/*` request reaches npm.

The packages must be **built** first (`dist/` is what the native ESM loader imports under
`node_modules`): `pnpm build` (or `pnpm exec turbo run build --filter=./packages/*`).
`pnpm ide:smoke` runs that build as a pre-step and asserts the local install end to end. The
route is dev-only (`apply: "serve"`): a production build has no `/__facilis/dev/packages/*`
route, no `vendor/` directory and no `file:` deps — it keeps the release path above.

| Env var | Default | Meaning |
|---|---|---|
| `FACILIS_IDE_LOCAL_PACKAGES` | enabled in dev | set to `0` to install from npm even in a dev build, to test a pinned release |

A release build has no version env var: the pins come from the committed
`packages/*/package.json` manifests, compiled in as `__FACILIS_MINIMUM_PACKAGES__` (D-198).

`vendor/locks/index.json` and `vendor/depcache/index.json` are **not** generated: the kernel
logs a warning and installs every project from scratch (slower, still correct).

## 3. Browser — Chromium via Playwright

There is no browser install step: the gates drive the **Chromium** build that the `playwright`
package resolves for the version pinned in `package.json`
(`playwright.chromium.executablePath()`), from the browser cache under
`PLAYWRIGHT_BROWSERS_PATH` (default `~/.cache/ms-playwright`). The package ships no browser, so
`pnpm install` downloads nothing. A host without that cache installs it once with
`pnpm exec playwright install chromium`; to test a newer build, put it in the cache and run the
gates. To move the package, bump `playwright`, reinstall, and run the gates.

A gate runs **on the host it was started on**. It needs what any Chromium needs: the platform's
shared libraries and a font. A normal developer machine (and `ubuntu-latest`) already has
both; a minimal image must provide them. **Fonts are load-bearing**: with none installed every
line box has zero height, the UI renders blank, and even `element.innerText` returns `""`.

The gates pass no `executablePath` — Playwright's own cache resolution is the knob, so a system
Chrome is not a supported override. Select another installed cache with:

```bash
PLAYWRIGHT_BROWSERS_PATH=/path/to/ms-playwright pnpm ide:smoke
```

Chrome is launched with `--no-sandbox`, `--disable-gpu` and `--disable-dev-shm-usage` (the
last one for containers with a small `/dev/shm`); `FACILIS_CHROME_FLAGS_JSON` adds switches,
for example `'["--host-resolver-rules=MAP studio.example 127.0.0.1"]'`.

## 4. Running the IDE

```bash
pnpm ide:dev
```

The IDE's `dev` script passes `--host`, so the server binds **every interface** — that is what
lets another machine (or the `facilis.home` proxy) reach it. Append `--host 127.0.0.1` to the
script call to keep it loopback-only; `pnpm ide:smoke` does exactly that for its own server.

- The dev server must send `Cross-Origin-Opener-Policy: same-origin` +
  `Cross-Origin-Embedder-Policy: require-corp` (they unlock `SharedArrayBuffer`); this is in
  `ide/vite.config.ts` and is asserted by the smoke test.
- Vite 8 rejects unknown `Host` headers. The sandbox forwards this app as `facilis.home`;
  `server.allowedHosts` allows it (override with `FACILIS_DEV_HOST`).
- **The dev script runs Vite's full-bundle mode** (`vite --experimentalBundle`, D-031).
  Middleware mode serves every module separately: a dev session issues thousands of requests —
  each guest process is a browser Worker loading the runtime's ~190-module graph, per spawn — and
  a long-lived proxy connection cannot absorb that (see the next bullet). Bundle mode serves a few
  chunks instead, so a whole session stays far below the proxy's per-connection cap. Run
  `pnpm --filter @facilis.dev/ide dev:middleware` for the old server when debugging a Vite plugin or
  the dev HMR semantics (bundle mode computes HMR boundaries in the browser).
- **Reverse proxy on HTTP/2 (still worth fixing).** nginx retires an HTTP/2 connection after 1000
  requests (`keepalive_requests`, formerly `http2_max_requests`); middleware mode crossed that
  boundary several times per session and Chromium lost in-flight module fetches, which failed a
  Worker's graph load and with it the install (`worker.js: process worker failed to start`).
  Bundle mode (D-031) keeps the volume below the cap, so this is no longer on the critical path,
  but raise the cap on the studio vhost (`keepalive_requests 100000;` /
  `http2_max_requests 100000;`) or serve it over HTTP/1.1 (`http2 off`) anyway — see D-029.
- In the UI: **New project -> name -> Create**. The IDE scaffolds a Facilis app in its VFS —
  the only creation path (D-051) — runs `npm install` and then
  `npm run dev -- --configLoader native`, and opens the preview at `/preview/3000/`.
  `Import a folder` / `Import a repository` cover existing code.
- The scaffolded project **is** `examples/todo-app` plus the IDE wrappers (D-062): editing
  the example changes what Create produces, and the smoke drives the framework endpoints
  from the IDE page rather than from code inside the project. The tree is inlined at IDE
  build time, so restart `pnpm ide:dev` after changing the example. In a release build the
  `@facilis.dev/*` dependencies are ordinary published packages installed from npm at each
  package's own committed version (D-166, D-198): a package change reaches a deployed project
  only through a published version, so bump the manifest, publish and rebuild the IDE, then
  create the project anew. A dev build instead vendors the workspace packages locally (D-196,
  §2); with `FACILIS_IDE_LOCAL_PACKAGES=0` it pins the committed versions like a release build.
- Deployment values: `pnpm facilis:env --dir examples/todo-app` prints where each runtime and
  public value comes from (secrets redacted), and `--example` regenerates the project's
  `.env.example` from `facilis.config.ts` (D-224). A value for local testing — a secret
  included — goes in the project's `.env`, never in the config: the dev server loads the file
  at boot in the IDE and outside it, and the file is gitignored. See [SECRETS.md](./SECRETS.md).

## 5. Headless acceptance — `scripts/dev/smoke-ide.mjs`

```bash
pnpm ide:smoke                       # starts its own dev server (first free port from :5199)
node scripts/dev/smoke-ide.mjs --url http://127.0.0.1:5173/   # use a running server
node scripts/dev/smoke-ide.mjs --only=chat                    # one suite (plus its prerequisites)
node scripts/dev/smoke-ide.mjs --skip=delete,mobile           # everything except these
pnpm ide:smoke:status                # who holds the host slot, which runs are registered
pnpm ide:smoke:reap                  # kill the groups of runs whose harness died
```

**One run per host (issue #270).** A browser gate boots Chromium plus a WebContainer kernel and
costs several GB of RAM, so the three IDE gates take an atomic slot lock
(`$TMPDIR/facilis-browser-e2e.lock`): a second run queues with
`FACILIS_BROWSER_LOCK_WAIT_MS=<ms>` or fails naming the holder. Each run registers the process
groups it spawned; the next run reaps those of a dead harness, and `pnpm ide:smoke:reap` does it
on demand. The gate re-executes itself under `scripts/e2e-watchdog.mjs`, whose liveness pipe
reaps the whole tree even when the harness is SIGKILLed. The dev server runs under its own
watchdog; Chrome is launched over a DevTools **pipe**, which closes with the gate process, so
the browser exits even when the gate is SIGKILLed. Every suite has a budget (`SMOKE_SUITE_<NAME>_TIMEOUT_MS`), every CDP
request times out (`CDP_TIMEOUT_MS`, default 30 s), and a global deadline
(`SMOKE_DEADLINE_MS`, default 15 min) writes `report.json` and exits 124. The same lock and
teardown apply to `ide:smoke:multitab` and `ide:smoke:prerender`.

It drives the real UI with Playwright (`scripts/dev/browser.mjs`) and asserts, in order: COOP/COEP headers, kernel online, home text rendered,
new-project dialog opens, project name filled, `Create` enabled, project created,
`preview-paint` boot mark, preview iframe mounted, preview answers `200` with HTML,
no page errors, no console errors, no failed requests. Exit code is non-zero on any failure.
If the page never reaches `kernel-online`, the run stops there and prints the Vite error
overlay and the console text (also written to `boot-failure.txt` beside the screenshot), so a
bundling regression names its cause instead of a later probe's `TypeError` (issue #267).

It then asserts the framework contract from the Facilis app inside the preview (after the
in-VM `npm install`): `health: ok`,
`manifest: ok` with **0 warnings**, a revision, `/_openapi.json` carrying `x-db-tables` for
`/api/todos`, an unauthenticated `/api/todos` → 401, and a **database roundtrip** — the smoke
registers a user, logs in (the session cookie is staged by h3's `setCookie` through
`@facilis.dev/nitro/session`, and survives to the next request), inserts a todo through the
authorized handler and reads the list back (11 endpoint checks). That last group is
the only in-VM proof that PGlite, the declared schema, RLS, permissions and the session middleware
work together inside the WebContainer. The smoke drives those requests from the IDE page
against the preview's `/preview/<port>/` base — same origin, so the session cookie applies —
because the generated starter is the reference app and carries no test instrumentation
(D-062); `scripts/dev/smoke-facilis.mjs` owns the assertions and dumps the preview HTTP body
+ dev log into `facilis-diagnostics.json` on failure.

It also runs `scripts/dev/smoke-intellisense.mjs`, before the write checks:
it asks the same Monaco TypeScript worker the editor uses (`getSemanticDiagnostics`) for
`src/app.tsx` and `src/main.tsx`, and fails on a module-resolution error (TS2307 "Cannot
find module"). That is the user-visible symptom of a generated project that does not install
the `@types/*` packages its imports need (react, react-dom): the IDE only feeds installed
`node_modules/**/*.d.ts` to the language service. An unreachable worker — or a worker/model
call that never settles — fails the check too, never counts as a skip (the harness races each
page promise so a wedge fails the smoke instead of hanging it).

It also runs `scripts/dev/smoke-write.mjs`, which drives the dev-only
`window.__ide` / `window.__facilis` handles through the real controller to verify the VFS write
path (SPEC §14.1 items 4-7, D-025): **A8** (write → Explorer + editor, client HMR without
reloading the preview document, and the in-VM server route reloading its handler), **A9**
(`applyPatch` multi-file batch, unsafe-path rejection before any write, revision refresh and
delete), **A10** (`git init` / status / commit over the VFS) and **A12** (flush +
`Page.reload` → the reloaded tab lands on its project, not Home, and the OPFS mirror
restores the uncommitted file). 24 checks, recorded in `report.json`; a failure also dumps
`write-diagnostics.json` (including the OPFS mirror manifest's view of the file, so "never
mirrored" and "never restored" are distinguishable).

The smoke then runs `scripts/dev/smoke-chat.mjs`: it opens the AI Chat activity view,
configures the **dev-only mock provider** in the real settings dialog (no key, no network), sends a
message, follows the clean-tree gate when it appears ("commit and continue"), reads the file the
mock wrote back from the VFS, checks the git-changes footer and clicks **Undo this turn**,
asserting the file is gone again. The mock streams its first answer in chunks (D-047) and answers
the commit-message side call, so the same run exercises the streaming bubble and the generated
message; the production build cannot select it (D-045). It finally clicks **Project instructions** and asserts
`AGENTS.md` lands in the VFS (D-048). The smoke covers the real settings/parser/patch/apply/undo
and instructions path without an LLM. The last step opens Home and deletes the project through
the typed-confirmation dialog, asserting both the files and the recent-list entry are gone
(D-050).

To exercise the PTC trace without a key, keep the **Mock (dev)** provider and send a message
containing "ptc" (or "esplora"): the mock answers with one exploration program, the runner
executes it, the trace card renders it, and the next call writes the demo file (D-101).

One page error is expected and filtered: the first edit in a project whose imports do not all
resolve makes Monaco 0.55.1's TS worker post a TS 6.0 diagnostic that carries a callback
(`DataCloneError … could not be cloned`). It is recorded as `knownPageErrors` in the report
instead of failing the run — an editor defect, not a VFS one (D-026).

**A12**'s strict condition (an uncommitted file surviving a reboot) used to fail because the
kernel's OPFS write-behind queue stopped draining after the in-VM install (fixed by the pin, D-030), and was
reported as `KNOWN` in `report.json` (`write.knownIssues`) instead of failing. The 2026-10-31
runs pass it: the flush + `Page.reload` restores the uncommitted file from OPFS.

Artifacts (screenshots + `report.json`) land in `SMOKE_ARTIFACTS`, default
`$FACILIS_TOOLING_DIR/smoke-artifacts/<epoch-ms>/`. A finished run keeps the newest
`SMOKE_KEEP_RUNS` dirs (default 5) and prunes the older ones, so repeated runs do not fill the
tooling dir; `--keep-artifacts` or a custom `SMOKE_ARTIFACTS` skips pruning and leaves the
layout to the operator (`scripts/dev/run-artifacts.mjs`).

| Env var | Default | Meaning |
|---|---|---|
| `STUDIO_URL` / `--url` | start own server on `SMOKE_PORT` | target origin |
| `SMOKE_PORT` | `5199` | port for the self-started dev server |
| `SMOKE_ARTIFACTS` | see above | evidence directory (pinned: pruning is skipped) |
| `SMOKE_KEEP_RUNS` | `5` | artifact dirs kept under the default root; older ones pruned at the end of a run |
| `BOOT_TIMEOUT_MS` / `PREVIEW_TIMEOUT_MS` | `180000` / `300000` | budgets |
| `FACILIS_PROBE_TIMEOUT_MS` | `120000` | budget for the preview to answer the framework endpoints |
| `FACILIS_WRITE_TIMEOUT_MS` | `45000` | budget for each A8/A9 write-and-observe check |
| `FACILIS_REBOOT_TIMEOUT_MS` | `120000` | budget for the A12 reboot/restore check |
| `FACILIS_PROFILE_DIR` | unset (throwaway profile) | reuse one browser profile across local runs — OPFS keeps the package manager store and depcache, so iterations after the first skip the cold install. Never for CI/verdicts |
| `PLAYWRIGHT_BROWSERS_PATH` | `~/.cache/ms-playwright` | Playwright's browser cache; point it at another installed Chromium cache |
| `SMOKE_DEADLINE_MS` | `900000` | hard ceiling for the whole gate; on expiry it writes the report and exits 124 |
| `SMOKE_SUITE_<NAME>_TIMEOUT_MS` | per suite (see `smoke-suites.mjs`) | budget for one suite; a timeout aborts the run |
| `CDP_TIMEOUT_MS` | `30000` | budget for one Chrome DevTools Protocol request |
| `FACILIS_VITE_HEAP_MB` | `4096` | `--max-old-space-size` for the gate's dev server |
| `FACILIS_BROWSER_LOCK` / `FACILIS_BROWSER_LOCK_WAIT_MS` | shared slot / `0` | host slot path and queue time |
| `FACILIS_BROWSER_RUNS_DIR` | `$TMPDIR/facilis-browser-runs` | run registry read by `ide:smoke:status`/`reap` |

Reference runs on 16 cores: kernel online **0.6 s** against an already-warm dev server
(**2.6 s** cold, while Vite is still transforming the app), preview painted **31-40 s** (in-VM
install dominates; ~103 s on a cold throwaway profile). The Facilis run is green end to end:
manifest zero warnings, editor IntelliSense clean, the **database roundtrip** green
(session survives, insert and read-back ok), A8-A12 green, and the Home delete flow green
(files + registry entry removed). Artifacts under `$FACILIS_TOOLING_DIR/smoke-artifacts/`.

The PTC sandbox runner (D-101) has its own targeted browser check, without booting the IDE:

```bash
node scripts/dev/check-ptc-runner.mjs
```

It serves the real `ide/public/ptc-runner.html` with the production CSP/COOP/COEP headers and
asserts the result comes back, the tool RPC round-trips, the worker's `fetch` is blocked, the
iframe origin is opaque and still relays while a program is stuck, a >30 s loop is terminated,
and a fresh sandbox works afterwards. Script: `scripts/dev/check-ptc-runner.mjs`.

### 5.1 Several projects at once — `scripts/dev/smoke-multitab.mjs`

```bash
pnpm ide:smoke:multitab              # starts its own dev server (first free port from :5201)
node scripts/dev/smoke-multitab.mjs --url http://127.0.0.1:5173/
```

One project per browser tab, several tabs at once (D-033/D-035): each tab boots its own
kernel, dev server and preview; `?project=<rootPath>` makes a tab reopen — and run — its
project after a reload; the same project cannot be open in two tabs (a Web Lock, surfaced as
a toast), and a tab holds exactly one project (opening a second replaces the first, and the
label is the folder name, never a create-form name). The smoke asserts, in order: two kernels
boot; tab A runs the default **todo** project and paints its login-page preview; creating beta
in tab A replaces alpha and labels the tab by the folder; tab B is opened at `?project=<beta>`
and paints the static **showcase** project — the two shipped template kinds (D-168), whose
different content is what proves the routing; both previews survive a forced reload on **their
own** kernel (both dev servers bind 3000, so the port identifies nothing); a third tab pointed
at tab A's project is refused and leaves no folder open; the boot restore is scoped (D-036 — a reloaded tab hydrates only the
project it opens: its real bytes come back, and a project it never opened stays out of its
VFS); one tab's write does not erase the other tab's paths from the shared OPFS index; Home's
"Open in a new tab" button opens a tab whose URL names the project and which boots into it
(the mirror is flushed first, so the opened tab finds the project on OPFS instead of calling
it gone and dropping it from the registry); a project created with a form name different from
its directory is labelled by the directory; and the recent-projects registry keeps every
tab's projects. Exit code is non-zero on any failure. Reference run on 16 cores: 53 checks,
~2 min (two in-VM installs; the opened tab's run is closed before it installs); artifacts
(screenshots + `report.json`) under `$FACILIS_TOOLING_DIR/smoke-multitab/<epoch-ms>/`, with the
same retention as §5.

### 5.2 A performance snapshot from the tab that is hanging — status bar **Snapshot**

`ide/src/vv/perf-capture.ts` (collect) + `perf-report.ts` (render) turn "it hangs on reload"
into one Markdown file, produced from the tab that is hanging rather than from a harness.
While a boot is in flight the IDE probes `__vv.diag()` once a second (it stops at
`preview-paint` + 3 samples, capped at 300); the status bar entry adds a burst of 5 probes
taken now and saves `facilis-perf-<ISO>.md` containing:

- the probe round-trip p50/p95/max plus a verdict. The probe uses the **same doorbell queue**
  as every syscall, so its latency is that queue's latency: ~105 ms on a healthy machine,
  2008 ms on the warm-reload report that motivated this (a 156 s boot is ~78 requests at
  2 s each, which is the whole explanation);
- the VFS trend (files / bytes / deferred) across the window, per-process silence, device and
  storage facts, and the tail of every open terminal;
- the raw JSON snapshot in a fenced block at the end.

It cannot profile workers — attach Chrome's Task Manager (`Shift+Esc`: the `fs-worker` entry
at 100 % means a busy thread, 0 % means parked on OPFS) and `chrome://inspect` for stacks.
The file stays on disk: nothing is uploaded.

To bisect a warm-boot stall without rebuilding, a dev build reads the levers off the URL
(dev only; a production build ignores it): `?boot=-deferCacheFiles`, `-deferRestoreRoots`,
`-mirrorLane`, comma-separated, prefixed with `-` to switch one off for that tab.

To bisect a warm-boot stall without rebuilding, a dev build reads the levers off the URL
(dev only; a production build ignores it): `?boot=-deferCacheFiles`, `-deferRestoreRoots`,
`-mirrorLane`, comma-separated, prefixed with `-` to switch one off for that tab.
`-depCache` is different in kind: it deletes the persistent `vv-depcache` store **before** the
kernel opens it, so that boot installs instead of restoring the `node_modules` snapshot — the
one experiment that separates "install every boot" from "restore every boot". The effective
set is logged once on the console (`[boot] flags …`), so a null A/B can be told apart from an
A/B that never applied.

## 6. Known in-VM constraints

| Constraint | Effect | Handling |
|---|---|---|
| Vite 8 (rolldown) wasm binding in the VM | the published `@rolldown/binding-wasm32-wasi@1.2.15` pinned `@emnapi/core@2.0.0-alpha.5`, which `@napi-rs/wasm-runtime@1.2.6` rejects (`TypeError: Cannot set properties of undefined (setting 'initWorker')`); rolldown's webcontainer fallback re-installed the same broken set | **resolved (D-207): the templates ship Vite 8** (`vite@8.3.5`) with the `@emnapi/core`/`@emnapi/runtime` `2.0.0-beta.2` override (verified boot). Upstream fix is [rolldown#11292](https://github.com/rolldown/rolldown/pull/11292) — history in §6.1 |
| No template locks / depcache | kernel logs `vendor/locks` + `vendor/depcache` warnings, installs from scratch (~25-45 s per project) | optional: run the upstream `vendor:locks` / `vendor:depcache` generators |
| `@rolldown/binding-wasm32-wasi` listed in templates | ~14 MB per install | required, not dead weight: Vite 8's rolldown loads this wasm binding in the WebContainer, so the entries stay on every bump (D-207) |
| PGlite dev database is in-memory | a worker restart would reset it (and every server-route edit restarts it) | the cluster is snapshotted to `<project>/.facilis/db/snapshot.tar.gz` and restored on boot, so data survives a dev-server restart (D-052). At most ~1 s of writes can be lost on an abrupt kill |
| Binary uploads live on the project filesystem in dev | the local driver writes `<project>/.facilis/binary/<hh>/<hash>` through the kernel VFS, so the OPFS mirror persists blobs like the dev database (D-052); production uses S3, and a production boot with `storage.driver: "local"` refuses storage with the `storage_local_in_production` manifest warning | leave the dev default `local`; set `driver: "s3"` + `bucket`/`region` and `FACILIS_S3_ACCESS_KEY_ID`/`FACILIS_S3_SECRET_ACCESS_KEY` (+ `FACILIS_STORAGE_SECRET`) in production — SPEC §5.10 |
| At-rest encryption is opt-in and needs a stable key even in dev | with `storage.encryption.enabled: true` the app stores AES-256-GCM ciphertext and every boot needs the same `FACILIS_STORAGE_ENCRYPTION_KEY` — there is no per-boot random fallback, because blobs written with a throwaway key would be undecryptable after a restart (D-117) | set `FACILIS_STORAGE_ENCRYPTION_KEY` (required when encryption is on; 32-byte KEK as base64 or 64-character hex) plus optionally `FACILIS_STORAGE_ENCRYPTION_KEY_ID` (active-key label, default `primary`) and `FACILIS_STORAGE_ENCRYPTION_RETIRED_KEYS` (JSON `{ "keyId": "key" }`, decrypt-only rotation) in the environment before starting the dev server; enabling it on a project that already holds plaintext blobs means re-uploading them — SPEC §5.10 |
| Storage streams end to end; the multipart parser materializes the upload once | the framework's storage/crypto/download path never buffers the whole file (D-117): the local driver writes a temp file and renames it, an S3 PUT stages the upload stream (ciphertext when encryption is on) to a `0600` temp file while hashing and counting it (SigV4 needs the payload hash and length) and deletes it after the PUT, and downloads stream with `content-length` taken from `facilis_files.size` (with encryption on there is no presigned S3 redirect — every download proxies through the app and decrypts). Uploading is not zero-copy for the whole request: `request.formData()` materializes the form once, bounded by `maxUploadBytes` (default 10 MiB, hard cap 100 MiB) | keep the upload limit within what the VM/browser can hold; nothing else to configure — SPEC §5.10 |
| Package managers cannot install plain-http URL dependencies | npm's `agent-base` HTTP agent makes the runtime skip the fetch-backed egress (`internal/http-egress` only egresses with the stock agent), so npm dials the virtual network and fails with `ENOTFOUND`; registry `https://` traffic is unaffected | **nothing on this path any more:** generated projects install everything, `@facilis.dev/*` included, with npm from the **https registry** (D-166), so no install touches the studio over HTTP. Do not reintroduce URL dependencies |
| Nitro's traced dist copies are ESM-only, but the VM loader resolved CJS conditions | `nitro@3.0.260903-beta` prunes `dist/node_modules` to the ESM build (`defu`: `main`/`require` → `lib/defu.cjs` is absent, only `dist/defu.mjs` ships); before the fork fix Vivari's `runtime/module.js` took the CJS/`main` target even for ESM imports and did not fall back to `module`, so resolution missed and the boot died with `Cannot find module …` | **no template workaround any more:** the fork's resolver returns the first condition target that exists (`fix/runtime-esm-only-targets`, PR #19), so nitro's vendored ESM copies load and the generated `package.json` no longer pins them (2026-10-29: `pnpm ide:smoke` green with the whole pin list removed). Only `picomatch` (nitro's builder `__require`s it at run time) and `@vercel/queue` (lazy, Vercel Queues preset) stay — see D-024 |
| Nitro's default dev runners cannot start | `node-worker`/`node-process` resolve their entry with `fileURLToPath(import.meta.resolve(…))`, and the VM runtime's `import.meta.resolve` is not a file URL → `TypeError: Invalid URL` | the template sets `devServer: { runner: "self" }` in its `facilis.config.ts` `nitro` section (single process); Nitro then owns the listener on **port 3000**, so the template's preview port is 3000 |
| Only npm is the project's package manager | the IDE vendors one, pinned in lockstep with the VM's Node: `NPM_VERSION` in `scripts/dev/vendor-assets.sh` must equal the template's `packageManager`, and `ide/src/facilis/package-manager.test.ts` fails if they drift. **The `file:` half of this row is superseded by D-166** (kept as history): npm re-derived a RELATIVE `file:` target when it normalized a spec, and inside the VM that derivation lost `/home` (`file:./vendor/x.tgz` → `/user/…`), so every install died on a tarball that exists. No tarball is installed any more — the `@facilis.dev/*` specs are exact registry versions — so `scripts/vendor-paths.cjs` is gone | bump both versions, rebuild `pnpm ide:assets`, re-run `pnpm ide:smoke` |
| Facilis template uses Vite 8 | the framework's `@facilis.dev/nitro` peers `vite@8.3.5` and its route-metadata pass imports `rolldown/utils` (the WebContainer-safe parser, D-093) | template ships `vite@8.3.5` + `@rolldown/binding-wasm32-wasi` + the `@emnapi/core`/`@emnapi/runtime` `2.0.0-beta.2` override (verified boot); every template kind ships Vite 8 since D-207 |

| Two tabs on one origin | each tab is its own kernel and dev server, so a pair costs ~0.7 GB of worker memory and the second tab boots +2.5-2.9 s (it restores the shared tree); both dev servers bind the same in-VM port, and the VFS mirror's index is per origin | preview traffic is routed per preview frame by the Service Worker, the index is merged per tab under a Web Lock, and the Studio claims each project so two tabs cannot open the same one — `pnpm ide:smoke:multitab` asserts it (D-033) |

### 6.1 Vite 8 in the VM (resolved — D-207)

The templates ship Vite 8 (`8.3.5` in the examples); D-207 lifts the D-021 Vite 7 pin. The
version comes from the **inlined example** (`example-template.ts` over `examples/*/`), not from
`ide/src/facilis/project-files.ts`, which holds no Vite pin. Bump policy: a Vite bump lands only
with a green `pnpm ide:smoke` (it asserts the preview document is the project), and the
`@rolldown/binding-wasm32-wasi` entries stay in the templates so the wasm binding resolves in
the WebContainer.

**History (the former Vite 7 pin).** The original failure was a dependency-set bug in rolldown,
not in this repo: `@napi-rs/wasm-runtime@1.2.6` sets `addonModule.initWorker`, which only
`@emnapi/core@2.0.0-beta.2` provides, while the published
`@rolldown/binding-wasm32-wasi@1.2.15` shipped `2.0.0-alpha.5`.

- **Upstream fix:** [rolldown#11292](https://github.com/rolldown/rolldown/pull/11292)
  ("update emnapi to 2.0.0-beta.2 and pin @napi-rs/wasm-runtime to 1.2.6", opened 2026-10-25)
  updates the emnapi pins and adds `scripts/misc/pin-wasi-binding-deps.mjs` so the published
  wasi binding stops floating with `~<latest>`. Vite 8.3.5 depends on `rolldown ~1.2.14`, so
  no Vite release was needed: a fresh install picks up the fixed binding.
- **Verified interim patch (2026-10-25), now shipped in the templates:** the generated project
  pins the peer — `"overrides": { "@emnapi/core": "2.0.0-beta.2", "@emnapi/runtime": "2.0.0-beta.2" }`
  in the project's `package.json`. Tested in the VM: after `npm install` with that override,
  `vite 8.3.5` started (`ready in 803 ms`, port bound) and the preview painted. Pinning
  `@napi-rs/wasm-runtime` to `1.2.5` (which pairs with alpha.5) was the other way round.

### 6.2 In-VM builds and prerendering (D-202)

`vite build` is proven in-VM (issue #80 spike, `docs/findings/prerender-hydration.md`): all
three prerender arms built and hydrated on both template stacks (`vite@7.3.8` and
`vite@8.3.5` + wasm rolldown). The shipping engine is the in-process Arm C pass — no worker,
no headless browser, no native binary — so the D-024 worker constraint does not apply to it.

| Fact | Value |
|---|---|
| 3-route prerender build, in-VM | 1.0–1.8 s (Arm C), 2.1–4.3 s (Arm A) |
| Host peak RSS, same builds | 292–948 MB (Arm A on vite 7 heaviest) |
| Guest memory observability | `process.memoryUsage` emulated (plateaus at 64 MB RSS); `__vv.diag()` `heapBytes: -1` — physical peak unmeasurable in-VM today |
| Default minification | green in-VM on both stacks (esbuild-wasm / oxc via the rolldown wasm binding) |
| "Accidental rolldown" on vite 7 | nitro's transitive rolldown 1.3.3 binding boots without the emnapi overrides; the vite 7 path is unbroken |
| Build-time fetch | loopback HTTP works in-VM; Node fetch has no CORS; external public endpoints to be verified by #83 |

The ~50-route scaling question (SPEC §13 risks 5/13) is answered by the prerender smoke gate
(#85): `pnpm ide:smoke:prerender` (scripts/dev/smoke-prerender.mjs) writes a 50-public-page
fixture through the kernel VFS, runs the IDE's "Prerender preview" action and asserts the
in-VM build completes, the preview hydrates the stored HTML (badge + `x-facilis-render`),
an undeclared route stays shell, and a declared auth-guarded route fails the build with
`prerender-ineligible` while the dev server keeps serving. Measured: **50-route full-stack
build 17.3 s in-VM**; the Chrome process tree (host RSS proxy) sits at ~4.4 GB before and
after — the build itself adds no measurable peak; guest memory stays unobservable.
Preview hrefs: the dev middleware rewrites root-relative hrefs to the preview base (D-202) —
a server href that cannot match the client basename is a React #418 hydration failure.

## 7. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Blocked request. This host ("…") is not allowed.` | Vite 8 Host check | `FACILIS_DEV_HOST=<host> pnpm --filter @facilis.dev/ide dev …` |
| UI renders but every text label is missing/blank | no fonts on the host (load-bearing: every line box measures zero) | install a font package (DejaVu/Noto) on the host or image |
| `[pnpm] load failed (Failed to fetch)` | `ide/public/vendor/pnpm-pack.bin` missing | `pnpm ide:assets` |
| `error when starting dev server: [facilis] failed to load …/facilis.config.ts` with no reason in the message | the project is pinned to a `@facilis.dev/*` version that predates a framework change (or is not on npm at all), or the IDE was built from stale package manifests: the in-VM config is validated by an older schema, so a section added since (e.g. `jobs`, D-107) is rejected at import by `defineConfig`, and the loader used to drop the schema error | the loader now prints the underlying cause (rerun `npm run dev` and read it). Redeploy so the pipeline publishes the committed versions and pins them, then **recreate the project** — packages are installed when the project is created. A project pinned below the IDE's per-package minimum is blocked at boot with an explicit update action instead (D-198) |
| `manifest` warns `storage_*` and the file routes answer `503 storage_unavailable` | binary storage failed to boot: `storage_local_in_production` means a production build still has `storage.driver: "local"`; `storage_s3_credentials_missing` / `storage_secret_missing` mean the `FACILIS_S3_*` / `FACILIS_STORAGE_SECRET` env vars are absent; `storage_encryption_key_missing` / `storage_encryption_key_invalid` mean `storage.encryption.enabled` is on but `FACILIS_STORAGE_ENCRYPTION_KEY` is absent or the key, key id or retired-keys JSON is malformed; `storage_boot_failed` is an unexpected driver-construction failure (the dev log carries the cause) | set the variables in the deployment environment, or fix the driver configuration, and restart; the rest of the app keeps working, only the file routes degrade (SPEC §5.10, D-116/D-117) |
| `Cannot find native binding` when a project's dev server starts | the project uses Vite 8 / rolldown without the in-VM wasm setup | see §6/§6.1: the templates ship `@rolldown/binding-wasm32-wasi` plus the `2.0.0-beta.2` emnapi override so the wasm binding loads in the VM (D-207); restore those entries if they were removed, and re-create the project from a template |
| `Could not resolve "../../../vfs/pkg/vivari_vfs.js"` | kernel wasm not built | `pnpm ide:wasm` |
| `ERR_PNPM_IGNORED_BUILDS` on a fresh install | pnpm 12 requires an explicit decision for every package with an install script | already configured in the root `pnpm-workspace.yaml` (`allowBuilds`); decide new ones there, never with an interactive `pnpm approve-builds` |
| `Failed to resolve import "@vivari/core"` | submodule not checked out | `git submodule update --init vendor/vivari` |
| Studio shows the Vite error overlay (or logs `@babel/parser` errors) although the code typechecks | the running `vite dev` predates a `pnpm install` / new workspace dependency (e.g. `@facilis.dev/core` for the IDE i18n), or caught a half-written file during HMR | restart the dev server (`Ctrl-C`, `pnpm ide:dev`) and reload the tab. Verify the live server end-to-end with `node scripts/dev/smoke-ide.mjs --url http://127.0.0.1:5173/` — it drives the real UI, not just the HTML |
| Port 5173 busy (`--strictPort`) | a previous dev server is still alive | `kill -TERM -- -<pgid>` (servers are started with `setsid`) |
| A reload still loads the previous build, or `Reset everything` is followed by the same failure | a Service Worker is not part of the browser's “cached files”: it stays registered and keeps controlling the origin, and CacheStorage/OPFS are not cleared by a cache wipe either | Home → `Reset everything` now unregisters every Service Worker, deletes every CacheStorage entry and wipes the OPFS VFS + dependency cache before reloading (`ide/src/vv/origin-reset.ts`). By hand: DevTools → Application → Service Workers → Unregister, then Application → Storage → Clear site data (all boxes) |
| An in-project `npm install` warns about a package version the template never pins (e.g. `react-dom@19.2.8` while the todo template pins `19.3.1`), and a later identical Run succeeds | stale per-origin VM state, not the template: the OPFS VFS still carries the previous project's `node_modules` and npm cache, so npm reconciles against a tree the current `package.json` never asked for (the generated package.json comes from the example, D-062, which pins `react` and `react-dom` in lockstep) | clear the VM state before touching the code: Home → `Reset everything` (wipes the OPFS VFS + dependency cache, `ide/src/vv/origin-reset.ts`), or in the project `rm -rf node_modules package-lock.json` and press Run again. If it reproduces from a fresh profile, it is a real install bug: capture the full `npm warn` block with its `While resolving`/`Found` lines |
| `File URL host must be "localhost" or empty on posix` at PGlite boot | **Chromium's file-URL parser is platform-dependent**: on Windows anything that is not a drive spec and does not have exactly three slashes is parsed as UNC, so `new URL("file:" + path)` = `file:/home/…` gets `home` as the URL **host** (`file://home/…`) and PGlite's self-located `pglite.data` lands outside the tree (Chrome 156 Windows vs Linux both reproduced) | fixed in the pinned kernel: `0a1eea1` recovers the path from a hostful `file:` URL in `fileURLToPath`/`Bun.fileURLToPath` (**kele23/vivari#2**, merged upstream as PR #35) — bump the pin if you are on an older one; `@facilis.dev/db` carries no shim |
| A test that globs `examples/todo-app` keeps seeing an old file list (e.g. `release-routes.test.ts` expects 14 routes, gets 8) after the example gained files | the vitest FS module cache (`--fsModuleCachePath=node_modules/.vitest-cache`, passed by the root `test` script) still holds the `import.meta.glob` transform of `example-template.ts` from before the files existed | delete the package cache (`rm -rf ide/node_modules/.vitest-cache`) and rerun; it regenerates |

## 8. Cleaning up

```bash
rm -rf /tmp/facilis-dev                    # toolchain + smoke artifacts (~3 GB)
pnpm exec playwright uninstall --all       # Playwright's browser cache
rm -rf ide/public/vendor                   # runtime assets (~7 MB, ~18 MB with the compiler)
rm -rf vendor/vivari/packages/*/pkg        # kernel wasm, rebuilt by ide:wasm
```

A killed `pnpm pg:e2e` run can leave its Nitro server and its host slot behind; the reaper
recipe and the automatic stale-slot reclaim are in [POSTGRES.md](./POSTGRES.md) §6.2.

## 9. Deploying the IDE — `ide.facilis.dev`

Production is a **Cloudflare Pages** project named `facilis-ide`, served at
<https://ide.facilis.dev>. `.github/workflows/deploy-ide.yml` runs on every push to `main`
that touches the IDE inputs, and it is the **one** release workflow: publishing and deploying
are a single pipeline (D-166). A `publish` job runs first when the push can change
`packages/**` (or when a manual run sets the `publish` input): it gates, stages and uploads the
`@facilis.dev/*` packages at their committed versions (D-198), and the publish script verifies
the registry before the build continues (§13). The build then reads the same committed
manifests itself, rebuilds the two gitignored artifacts it needs (`pnpm ide:wasm` — cached by
kernel commit — then `pnpm ide:assets`; the third build artifact, the headless browser, is only
used by `pnpm ide:smoke`), runs
`pnpm --filter @facilis.dev/ide build:app`, and uploads the finished `ide/dist` with
`wrangler pages deploy`. A push that does not touch `packages/**` skips the publish job; the
IDE still pins the committed versions. **Nothing is run locally**, and Cloudflare's own Git
integration is deliberately not used (D-077): it cannot cache the Rust/Wasm toolchain, and the
pipeline should deploy exactly the tree this repo builds.

The agent build in CI is the same one described in §1–§2; the only difference is that the
kernel Wasm is restored from the Actions cache (keyed by the pinned `vendor/vivari` commit)
instead of rebuilt.

### 9.1 Headers and caching — `ide/public/_headers`

Vite copies `ide/public/_headers` into `ide/dist`, and Pages parses it there (it is never
served). Rules stack, so cross-origin isolation lives on `/*` and the per-path rules only
add caching: `assets/*` is content-hashed and `immutable`; `vendor/` (the runtime CLIs the
kernel fetches by name) and the DevTools trees revalidate. `_headers` is the only place
these live — do not configure them in the Cloudflare dashboard, or a repo build stops
matching production.

The workflow asserts the deployed production URL carries COOP/COEP and that the shell,
service worker and PWA files answer `200`, so a header regression fails the deploy instead of
shipping an IDE whose kernel cannot boot.

### 9.2 One-time account setup

The operator supplies two repository secrets and adds one custom domain; nothing runs locally.

1. **API token.** Create a token on the account that owns `facilis.dev` with the single
   permission `Account → Cloudflare Pages → Edit` (project creation and deploy). No zone-wide
   rights are needed. Store it as `CLOUDFLARE_API_TOKEN`.
2. **Account id.** Dashboard sidebar (or `GET /client/v4/accounts`) → store it as
   `CLOUDFLARE_ACCOUNT_ID`; it is not secret, but the workflow reads both from the secrets
   store.
3. **First deploy.** A push to `main` (or **Deploy IDE → Run workflow**) creates the Pages
   project `facilis-ide` (`production_branch: main`), deploys and verifies the headers on
   `facilis-ide.pages.dev`. Account state is read back on later runs, so a deleted project
   needs nothing but a re-run.
4. **Custom domain, once.** In the dashboard open **Workers & Pages → facilis-ide → Custom
   domains → Set up a custom domain**, enter `ide.facilis.dev` and activate it: because the
   zone is on Cloudflare, Pages creates the proxied CNAME and the certificate itself. The
   workflow's domain step is only an attempt for tokens that also carry the zone permissions —
   without them it prints a warning and the click above is the whole setup.

Re-run the workflow after step 4 and the verify step also checks the custom origin; the
certificate takes a few minutes on the first activation.

## 10. Real git in the IDE — the same-origin proxy (D-079)

Git hosts send no CORS headers on their smart-HTTP endpoints, so the tab reaches git through a
stateless proxy that forwards `/git-proxy/<host>/<path>` to `https://<host>/<path>` and adds the
CORS headers. The same handler runs in three places:

- **`pnpm ide:dev`** — `ide/vite.git-proxy.ts` mounts it as Vite middleware, on the dev server's
  own origin. Nothing to start, nothing to configure; `projects.gitProxy` defaults to
  `"same-origin"` in the open profile.
- **`ide.facilis.dev`** — `ide/functions/git-proxy/[[path]].ts` is a Cloudflare Pages Function
  deployed with the SPA, so the browser needs no CORS at all (`connect-src 'self'`). The host
  allowlist comes from the `GIT_PROXY_ALLOW` environment variable in the Pages project
  (comma-separated; unset = `github.com`, `gitlab.com`, `gitea.com`, `codeberg.org`).
  Wrangler picks `ide/functions/` up on its own because the deploy step already runs from
  `ide/`; no extra configuration or route file is needed.
- **A self-hosted deployment** — run the reference server and put it behind the same origin (or
  declare its URL):

  ```sh
  node scripts/dev/git-proxy.mjs --port 8787 --allow github.com,gitlab.acme.example
  ```

  then either reverse-proxy `/git-proxy/*` to it (keeps `"gitProxy": "same-origin"`) or set
  `projects.gitProxy` to `http://host:8787` / `https://git-proxy.acme.example` — a cross-origin
  proxy must also be listed in `network.connect` so the CSP allows it, and must name the IDE
  origin with `--allow-origin https://ide.acme.example`.

### Who may call it (D-208)

The IDE is a static SPA, so there is no session a proxy could verify, and the handler does not
pretend otherwise: it bounds the caller instead of authenticating it.

- **Origin.** A browser may call the proxy only from the deployment's own host, or from an
  origin listed in `GIT_PROXY_ALLOWED_ORIGINS` (a cross-origin deployment names the IDE origin
  there). `Origin: null` and every other origin get a `403` with no CORS headers. The
  comparison is host+port and ignores the scheme, so a TLS-terminating reverse proxy in front
  of the standalone server still matches. Requests without an `Origin` header are not browser
  pages (native git, the availability probe); they pass, and the host allowlist still bounds
  them.
- **Token, by default.** Git traffic needs an `Authorization` header: `info/refs`,
  `git-upload-pack` and `git-receive-pack` answer `401` without one, while a host's login
  endpoints stay open — otherwise nobody could obtain the token — and a preflight, which
  never carries headers, is answered first. The host verifies that token; the proxy only
  refuses the anonymous caller, so a public deployment cannot be used to clone through its
  egress. A deployment that wants anonymous public clones opts out with
  `GIT_PROXY_REQUIRE_AUTH=0` (Pages and `pnpm ide:dev`) or `--allow-anonymous` (standalone);
  the import dialog then falls back to the REST importer for a host it can reach.

### Rate limiting is the edge's job

Nothing in the handler can tell one browser tab from another, and a counter would make it
stateful. Put the limit in front of it: a Cloudflare WAF rate-limiting rule on `/git-proxy/*`
(per IP, blocking, e.g. 120 requests/minute) is what keeps the proxy from being used as an
anonymous hop toward a host's abuse detection, and from burning the account's Workers quota.
Enable the usage/billing alerts on the same account, and keep `GIT_PROXY_ALLOW` to the hosts the
deployment actually uses — the proxy must never become a general-purpose fetcher for them.

The proxy keeps no state: no storage, no cache, no cookies, and no per-request logging — only one
startup line. Request bodies are streamed, never read, and the `Authorization` header only passes
through. The host allowlist remains the outer boundary: it must name the hosts the deployment
may reach, and loopback/private hosts must not be added (the proxy would become a path into its
own network). Because the token transits the proxy, run it on the deployment's own origin or in
the company's network; there is nothing to back up or clean up.

## 10.1 Dev-only egress bridge for server-side calls (D-229)

A generated project's Nitro routes and jobs run inside the WebContainer, so their `fetch` is a
browser fetch: a backend that sends no CORS headers works deployed and fails in the preview. The
project declares what it reaches; the IDE dev server proxies it, in development only.

1. Declare the targets in the project's `facilis.config.ts` — this is the whitelist, and the
   methods and headers are per target:

   ```ts
   egress: {
     enabled: true,
     targets: [
       { id: "billing", origin: "https://billing.example.com", methods: ["GET", "POST"] },
     ],
   },
   ```

2. Let the IDE dev server approve the same id (the deployment config is JSON; the file is the one
   `FACILIS_DEPLOY_CONFIG` points at, §3 of [MANAGED-DEPLOYMENT.md](./MANAGED-DEPLOYMENT.md)):

   ```json
   { "schemaVersion": 1, "profile": "open",
     "network": { "egress": { "enabled": true, "targets": [
       { "id": "billing", "origin": "https://billing.example.com" }
     ] } } }
   ```

   ```sh
   FACILIS_DEPLOY_CONFIG=/tmp/facilis-egress.json pnpm ide:dev
   ```

3. Run the project. The adapter in `@facilis.dev/nitro` (serve mode only) rewrites a matching
   server-side `fetch` to `http://<ide-origin>/__facilis/dev/egress/<id>/<path>`; the IDE origin
   reaches the dev-server process as `FACILIS_IDE_ORIGIN` through the run manifest's `env`, which
   the kernel merges into the run shell. No project code changes.

What is deliberately absent: a production proxy (deployed Node already works, and a route would
add SSRF and auth surface), WebSocket upgrade, and any host the project did not declare. The
handler never forwards `cookie`/`set-cookie`, buffers neither body, follows no redirect and logs no
header or body value; with the gate disabled it answers `404` and prints one actionable line in the
dev server's console. `pnpm build` contains no adapter, so a deployed server calls the target
directly.

## 11. GitHub sign-in (device flow) in development (D-082)

The git dialogs offer "Sign in with GitHub" when the deployment configures an OAuth app. The
flow needs github.com through the same proxy, so the dev server is enough; there is no
callback URL and no secret.

1. Register the client once — either a **GitHub App** (this is what the hosted IDE uses,
   D-165) or an **OAuth App**. Both need **Enable Device Flow** and an empty callback URL:
   - **GitHub App**: Settings → Developer settings → GitHub Apps → **New GitHub App**;
     repository permissions `Contents: Read and write` (`Metadata: Read-only` comes for
     free), no webhook. Install it on the account whose repositories you push to — a user
     access token only reaches accounts where the app is installed — then copy the **client
     id** (`Iv23…`).
   - **OAuth App**: Settings → Developer settings → OAuth Apps → **New OAuth App**; any name
     and homepage work. Copy the client id (`Iv1.…`). No installation step, but the token
     carries the blanket `repo` scope.
2. Point the build at a config that carries it:

   ```json
   { "schemaVersion": 1, "profile": "open",
     "projects": { "gitOAuth": { "github": { "clientId": "Iv1.0123456789abcdef" } } } }
   ```

   ```sh
   FACILIS_DEPLOY_CONFIG=/tmp/facilis-oauth.json pnpm ide:dev
   ```

3. For the hosted build, the same key goes into the deployment config the CI uses:
   `deploy/ide.facilis.dev.json` carries the client id and the deploy workflow passes the file
   through `FACILIS_DEPLOY_CONFIG` (D-077/D-165). The id is public, so it is not a secret.
   Without the key the button is absent and the dialogs keep asking for a token.

The token lives in the tab's memory only: a reload asks for a new sign-in, and **Sign out**
drops it. The device code is shown in the dialog, never logged; the OAuth calls are
`/git-proxy/github.com/login/device/code` and `/git-proxy/github.com/login/oauth/access_token`,
so the dev proxy's allowlist must contain `github.com` (the default does).
## 12. AI probe — live model cost and speed (`scripts/dev/ai-probe.mjs`)

A live probe for the IDE chat: it sends realistic feature requests to a real provider,
measures token consumption and latency, then runs the generated patches through the same
24-rule validator the chat uses and (optionally) typechecks them. It is **not part of the
gate** — it needs the network and a real key.

**Setup.** The key lives in the gitignored `ide/.env`, the same file Vite reads:

```sh
cp ide/.env.example ide/.env
# then set VITE_DEEPSEEK_API_KEY=... (and optionally VITE_DEEPSEEK_MODEL / VITE_DEEPSEEK_BASE_URL)
```

In dev the IDE seeds the DeepSeek preset from those variables (the D-045 settings, dev-only
and mode-gated), so the chat is configured on first boot without typing the key. Unset
`VITE_DEEPSEEK_API_KEY` to fall back to whatever the settings dialog saved. The value is
inlined into the dev bundle only, so never put a production key there.

**Run.**

```sh
pnpm ai:probe                                   # 5 tasks x 3 transport variants
pnpm ai:probe -- --tasks=route-stats,page-stats --configs=chat-default
pnpm ai:probe -- --prompt=golden --configs=flash-nothink
pnpm ai:probe:check /tmp/facilis-dev/ai-probe/<ts>/results.json
```

Each run writes `results.json` (per-call metrics and raw answers) and `summary.md` under
`/tmp/facilis-dev/ai-probe/<ts>/`. The checker applies each answer to a scratch copy of
`examples/todo-app` and runs the project's own `tsc`, which catches what the structural
validator cannot (wrong import paths, invented handler shapes, bad helper APIs).

**What it measures.** Time to first token, wall time, prompt/cache-hit/completion/reasoning
tokens, patch count, validator errors and warnings, and the off-peak dollar cost of the run.
Prompt variants exist to size the quality gap: `baseline` (the IDE prompt as shipped),
`conventions` (a short API-conventions addendum) and `golden` (the project's own route, page
and schema as few-shot examples). The probe caps output at 16k tokens; the IDE sends no
`max_tokens`, so a `finish_reason: length` here only says the answer was very long.

### 12.1 Design eval — does the page come out right?

`pnpm ai:eval` sends the six fixed cases in `ide/src/ai/design-eval.ts` through the chat's own
system prompt (patch-only mode, the project's `DESIGN.md` included) and scores every answer with a
deterministic rubric: page shell, role tokens, the four async states, no new dependency, no motion
library, copy. Pass rate per criterion, warnings, output tokens and wall time land in
`/tmp/facilis-dev/design-eval/<ts>/summary.md`.

It needs the same key as the probe and is opt-in twice — `DESIGN_EVAL=1` gates the test, so a
normal `pnpm test` never spends tokens even when `ide/.env` is populated. The scoring itself is
pure and always runs in the suite (`design-eval.test.ts`, `design-eval-report.test.ts`), which is
what CI gates on. `DESIGN_EVAL_SEEDS` (default 3) and `VITE_DEEPSEEK_MODEL` shape a run.

## 13. Publishing the framework packages — `@facilis.dev` (D-164/D-166)

The nine `packages/*` packages publish to public npm under the `@facilis.dev` organization
scope. There is no separate publish workflow: publishing is a job inside
`.github/workflows/deploy-ide.yml` (see §9), because the deploy has to publish first and then
pin the version it just published. The job runs when the tree has something to publish:
`packages/` or `tsconfig.base.json` differs from the last release tag `vX.Y.Z` (D-183/D-184),
test modules excepted, or no tag exists yet. A push and a manual **Deploy IDE** run are decided the
same way, so re-running a deploy publishes nothing; the `publish` input only forces a re-publish
when the diff is empty (a failed upload, or a bad one). It gates the published surface
(`turbo lint/typecheck/test/build --filter=./packages/*` plus
`scripts/check-file-length.mjs`), then stages and uploads each package. Once the upload
finishes, `scripts/publish-packages.mjs` verifies the registry — it polls until every package
reports its own committed version as `latest`, up to ~8 minutes, because npm processes an upload
asynchronously and the metadata lags by minutes — before the IDE build continues, so a failed or
inconsistent publish fails the deploy instead of shipping a template pinned to packages that
are not there. The build reads the same committed manifests and the generated-project template
pins every `@facilis.dev/*` dependency to its own package's version (D-166, D-198). A deploy
with nothing to publish skips the job; the IDE still pins the committed versions.

Versions are committed, not derived (D-198): each `packages/*/package.json` carries the version
that package publishes, versions may diverge, and a minor/major release is a manifest edit in a
PR. The script refuses a `0.0.0` placeholder, an unparseable version, or a version already on
npm — a retry never mints a second version; a half-failed release is retried at the same
committed version once npm serves it. The release tag names the set by its headline (highest
committed) version and the release notes carry the full `name@version` ledger, verified after
creation. The manifest that reaches npm is staged by `scripts/publish-packages.mjs`: `exports`
resolve to `dist/*.js`, internal deps are pinned to each target package's committed version,
`devDependencies`/`scripts` are dropped and test modules are filtered out — publishing the
workspace manifest directly is not installable.

**One-time setup — trusted publishing (OIDC), no token.** The upload authenticates with npm
[trusted publishing](https://docs.npmjs.com/trusted-publishers): the job mints a short-lived
GitHub OIDC token (`permissions: id-token: write`) and the npm CLI exchanges it for a publish
credential, so no long-lived npm token is stored, logged or rotated. On npmjs.com, for **every**
published package (Settings → Trusted Publisher → GitHub Actions), set organization
`facilis-dev`, repository `facilis`, workflow filename `deploy-ide.yml` (filename only), no
environment, and allow `npm publish`; `npm stage publish` is always allowed. Required: npm CLI
≥ 11.5.1 and Node ≥ 22.14 — the pinned Node 26 ships one. The workflow checks the CLI version, the
`id-token: write` permission and the absence of a token before the long build, and fails with a
named error otherwise; provenance is attached automatically. It works on GitHub-hosted runners
only (never self-hosted), and a token in the environment would silently take precedence, so
`NPM_TOKEN` must not exist — delete the old repository secret.

**A trusted publisher is configured per package and expires unvalidated.** A new configuration
must complete its first successful publish within **2 days** (npm policy since 2026-10-02);
after that it can neither be used nor edited, and must be deleted and re-created. So the first
release after adding the publishers is the validation run — a push that changes `packages/`, or
a `workflow_dispatch` with `publish=true`.

Every published set is also recorded in git: the deploy job tags that commit with the headline
version `vX.Y.Z` and opens a GitHub Release whose notes name every published `name@version` plus
the generated PR notes (D-183, amended by D-198), so the Releases page is the ledger of what npm
serves. `pnpm release:status` compares the committed `packages/*/package.json` versions with
npm's `latest` per package and exits non-zero on any drift (a bump not yet published, npm ahead
of the checkout, an unpublished package, or an unreachable registry); the last tag is shown as
information only. The deployed IDE shows its per-package minimum in the status bar, next to the
branch: it is a build-time literal, otherwise visible only in the deploy log. A minor (or major)
release is a version edit in the package manifests, merged through a PR — there is no version
input or flag. `0.1.0` predates the tags and has none.

**Local rehearsal and manual release.**

```sh
pnpm release:status          # committed versions vs npm latest (exit 1 on drift)
pnpm publish:dry-run         # build, stage, npm publish --dry-run (pre-release rehearsal;
                             # npm refuses versions already published — expected after a release)
pnpm publish:packages        # real publish (needs npm login on the org)
```

`npm publish` inside a package directory is never right: the workspace `exports` point at
`src/*.ts` and the deps use `workspace:`, both of which npm rejects or resolves wrong. A local
`pnpm publish:packages` authenticates with `npm login` (trusted publishing is CI-only).

## 14. Postgres e2e on a shared machine — `pnpm pg:e2e`

`pnpm pg:e2e` is the Node-side acceptance gate for the real Postgres driver (D-068): it builds
four packages, boots a PGlite Wasm cluster, a TCP wire server and a production Nitro server,
then drives the framework endpoints over HTTP. It needs no database server and no browser, but
it is **not** cheap: one run is a multi-process tree, and three concurrent runs saturated a
shared 16-core dev machine (loadavg 48/99/68) and froze the maintainer's desktop (issue #153).

Rules on a shared host:

- **One run at a time.** The harness takes an atomic per-host slot
  (`$TMPDIR/facilis-pg-e2e.lock`) and refuses a second concurrent run, naming the holder's pid
  and cwd. Queue with `FACILIS_PG_E2E_LOCK_WAIT_MS=<ms>`; a slot whose holder pid is gone is
  reclaimed automatically, so a killed run does not wedge the next one.
- **Never alongside the browser gates.** `pnpm ide:smoke` / `pnpm ide:smoke:multitab` boot
  a browser plus a WebContainer kernel per tab. The browser gates now serialise themselves on their
  own host slot (`$TMPDIR/facilis-browser-e2e.lock`, §5), but keep them off a loaded box.
- **Check the load first** (`cat /proc/loadavg`; a 16-core box is busy well before 16).
- Every phase has a budget that kills the whole process group and names the phase, and the
  server runs under a watchdog that reaps its group when the harness dies — including SIGKILL,
  where no handler and no `finally` can run. The guarantee table, the budgets and the reaper
  recipe are in [POSTGRES.md](./POSTGRES.md) §6.1–§6.2.

```bash
cat /proc/loadavg
pnpm pg:e2e                                # one run per host
FACILIS_PG_E2E_LOCK_WAIT_MS=600000 pnpm pg:e2e   # queue for the slot instead of failing
```

