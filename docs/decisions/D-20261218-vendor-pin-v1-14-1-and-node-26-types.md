# D-20261218-vendor-pin-v1-14-1-and-node-26-types — Vendor pin v1.14.1 and Node 26 types

**Status:** accepted (2026-12-18)

**Context.** The dependency refresh on this branch found that `@types/node` 26 no longer
typechecks the vendored `@vivari/core` source. `OutputStream` extended
`ReadableStream<string>` and re-declared `[Symbol.asyncIterator]()` as returning
`AsyncIterableIterator<string>`; in a program that loads Node 26 types the global
`ReadableStream` comes from `node:stream/web` and its `ReadableStreamAsyncIterator` also
requires `Symbol.asyncDispose`, so the override and the `asOutputStream` cast failed to
typecheck. The `c1a3d74` pin (upstream `v1.14.0`) therefore held the workspace on
`@types/node` 22.20.8. The fork fixed the type in `1019979` (reported as
[kele23/vivari#8](https://github.com/kele23/vivari/issues/8)), and `facilis/main` now sits
at `aef6582` (`v1.14.1-3-gaef6582`: upstream `v1.14.1` plus the fix and the fork notes).

**Decision.**

- **Bump the gitlink to `aef6582`**; the submodule worktree stays clean and is never edited
  (D-030).
- **Move `@types/node` to 26.6.12**, matching the Node 26 runtime the IDE ships. The type
  surface no longer lags behind the runtime.
- **Keep the fix upstream.** The downstream code adds no cast, suppression or local copy of
  `OutputStream`; the fork's `1019979` is the change that makes Node 26 types work.
- **Nothing else in the window needs a downstream sync.** No Rust crate changed, so the
  existing Wasm artifacts stand; `packages/studio/public/sw.js` is unchanged. The only
  upstream studio file touched is `templates.ts`, which the IDE does not carry (Facilis
  owns its template system).
- **Wait for the Explorer's children in the keyboard gate.** The ArrowDown check focused
  the root row as soon as the tree rendered and pressed the key before the asynchronous
  `readdir` filled the children; it failed intermittently after the pin moved. The smoke
  now waits for a second `treeitem` and still fails the check when children never render.

**Consequences.** `@types/node` 26.6.12 typechecks every workspace program against the
vendored fork; the IDE smoke runs Vite 8.4.4 and Rolldown 1.5.1 on the `v1.14.1` engine.
`ide/README.md`, `docs/STATUS.md`, `docs/SPEC.md` and `vendor/README.md` carry the new
pin. The fork's `facilis/main` is the record of the engine change; this repository records
only the pin and the downstream effect.

**Verification.** On 2026-12-18 with the pin at `aef6582` and `@types/node` 26.6.12:
`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and the full `pnpm ide:smoke`
all passed. `git submodule status` is clean at `aef6582`; `pnpm peers check` still
reports only the pre-existing Nitro test-only `@opentelemetry/instrumentation-fetch`
peer mismatch.

Written by an AI agent on behalf of @kele23
