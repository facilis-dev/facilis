# D-021 — The IDE dev environment is scripted, and the browser path is verified
**Status:** accepted (2026-10-25)

The IDE can only run when gitignored build outputs exist: the kernel's Rust->Wasm `pkg/` dirs,
the kernel's real-CLI assets (`npm-pack.bin`, `pnpm-pack.bin`, `sqlite3.wasm`), and a browser
with system fonts. They are produced by `scripts/dev/` (`build-kernel-wasm.sh`,
`vendor-assets.sh`, `browser.mjs`) and exercised by `scripts/dev/smoke-ide.mjs`, wired as
`pnpm ide:wasm`, `ide:assets`, `ide:dev`, `ide:smoke`. The recipe, pinned versions and
troubleshooting are [`docs/DEV.md`](../DEV.md); the scripts must stay the only way in.

**Context:** the target sandbox has no root, no writable `$HOME`, no `cc`, no `xz`, no browser
and no fonts, but it does have network. Reproducing upstream's pipeline therefore means Zig as
the host linker for Rust build scripts, a prebuilt `wasm-bindgen` seeded into wasm-pack's cache,
and npm/pnpm tarballs extracted instead of installed. Without fonts, Chromium measures
zero-height line boxes: the UI renders blank and even `innerText` is empty.

**Consequences:** the browser path is proven — kernel online 572 ms, project created, in-VM
`npm install`, dev server bound, preview painted at 31 s, 16/16 smoke checks; evidence under
`$FACILIS_TOOLING_DIR/smoke-artifacts/`. The browser provisioner changed since (Playwright,
D-20261210-the-browser-gates-run-on-playwright) and the templates moved to Vite 8 (D-207); the
scripted-environment decision is the part that stands. `build:app` (the IDE's full `vite build`)
is still not part of the pass. This unblocks the Phase 0 browser items A1-A3, A6 and A8-A12 that
were waiting on a harness.
