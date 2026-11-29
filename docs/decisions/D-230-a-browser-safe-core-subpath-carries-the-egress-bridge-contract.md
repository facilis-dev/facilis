# D-230 — A browser-safe core subpath carries the egress bridge contract
**Status:** accepted (2026-11-29)

**Context.** D-229's bridge has two strings both halves must agree on: the environment variable
the IDE puts in a project's run manifest (`FACILIS_IDE_ORIGIN`) and the path its dev-only proxy
mounts (`/__facilis/dev/egress`). They lived in `packages/core/src/egress-config.ts`, reachable
through `@facilis.dev/core` and `@facilis.dev/core/config`. The IDE is a browser app, and
importing them from the root barrel pulled the barrel's `route.ts`/`sudo.ts` `@facilis.dev/db`
values — Drizzle plus `node:module`, `node:path`, `node:crypto`, `node:fs` — and
`@facilis.dev/auth`'s `node:zlib` into the Vite dev graph. Rolldown externalized those builtins to
a stub with no named exports, so the dev page served a build-error overlay and never mounted,
while `vite build` stayed green because the production bundle tree-shakes the re-exports away
(issue #267). `/config` is no fix either: it imports zod, which the IDE graph did not carry.

**Decision.** Split the bridge contract from the config section.
`packages/core/src/egress-origin.ts` holds both strings with no imports;
`egress-config.ts` re-exports them, so the root barrel and `/config` keep exporting them
unchanged. The package gains `"./egress-origin"`, the browser-safe entry, and `ide/src` imports
the strings from there — never from the root barrel.
The rule is structural, not a convention: `ide/src/browser-graph.test.ts` walks the IDE's import
closure (every non-test module under `ide/src`, following relative specifiers and
`@facilis.dev/*` through each package's committed `exports` map) and fails on any reachable
`packages/db` module, unresolved framework specifier or `node:` value import, naming the import
chain that reached it. It is the gate `vite build` cannot be, because production tree-shaking
hides exactly this class of regression.

**Rejected.** Importing `/config` for the constant — it drags zod into the IDE bundle for a
string. Duplicating the value in `ide/src` and pinning the two copies with a test — the bridge
contract then lives in two places and the framework stops being the source of truth. Reordering
the root barrel — it must export the route helpers, and those need `@facilis.dev/db` values, so
no ordering makes the barrel browser-safe.

**Consequences.** A browser-safe entry module beside the server-side one is the pattern when IDE
code needs a constant from a package that reaches Node or the database; the graph gate fails any
new root-barrel import from `ide/src` transitively. The other half of the same seam — the
project's runtime-env boot rejecting the injected origin — is D-231. The value must stay import-free to keep the
entry safe, which the gate also enforces. `pnpm ide:smoke` now stops at a failed boot and prints
the Vite overlay and the console text instead of dying on
`Cannot read properties of undefined (reading 'getSnapshot')` in the next probe.

**Verification.** `ide/src/browser-graph.test.ts` fails on the pre-fix import naming
`ide/src/vv/project-manifest.ts` → `packages/core/src/index.ts` → `packages/db/src/index.ts`,
and passes with the subpath; `ide/src/vv/project-manifest.test.ts` keeps D-229's manifest
behaviour green; `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and
`pnpm ide:smoke` are green.
