# D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface — The example dependency surface is the framework's install surface
**Status:** accepted (2026-12-13)

A generated project's manifest is a **copy of an example's `package.json`**
(`fullstackPackageJson`, `ide/src/facilis/fullstack-files.ts:80-92`): every entry an example
declares ships to users, and nothing else decides what `npm install` fetches. The examples'
dependency list is therefore not repo convenience — it is the product's install surface. Today the
four examples declare between 16 and 32 entries each and the same library reaches a project twice:
`zod` 4.6.7 is a dependency of `@facilis.dev/core`, `nitro` and `i18n-db`, yet 24 example files
import it bare. A duplicate is not cosmetic: two `zod` copies break `instanceof` and schema
identity, two `drizzle-orm` copies split the table builders, and a second `react` or
`react-router-dom` is a second instance of module-level state and context.

**Decision.** An example — and therefore a generated project — declares direct dependencies only
from this surface: **`@facilis.dev/*`, `react`, `react-dom`, `vite`**, plus the closed exception
list below. Every other third-party library is owned by a Facilis package and reached through that
package's entry point or a documented subpath. A project never declares a library a Facilis package
already owns: pnpm's isolated layout would give it a second instance, and the guard of #359 fails on
one.

**1. The allowed surface, and what removes each exception.** Exceptions are entries that cannot
leave today for a structural reason; each names the change that retires it, so the list cannot grow
silently (a new entry needs a new decision).

| Entry | Where | Why it cannot leave yet | Retired by |
|---|---|---|---|
| `typescript` | all four | `scripts.typecheck` is `tsc -p`; pnpm links binaries from direct dependencies only | an owned `facilis typecheck` runner |
| `vitest` | all four | `scripts.test` is `vitest run`, and colocated `*.test.ts` import it by name | an owned `facilis test` runner |
| `oxlint` | all four | `scripts.lint` is the binary in the project's own `.bin` | linting the example from the repo root, or an owned runner |
| `@types/react`, `@types/react-dom` (19.3.0, D-034) | all four | pnpm exposes no transitive `@types`; the project's own `tsc` and the IDE's type service need them | React shipping its own types, or the in-IDE compiler injecting them (D-230) |
| `marked`, `@mdx-js/mdx` | `docs-app` | SPEC v1.39 keeps the Markdown/MDX pipeline example-local | a SPEC change promoting the pipeline into a framework package |

`vite` itself stays explicit because `scripts.dev`/`build` are that binary and
`@facilis.dev/nitro` keeps `vite` an **optional** peer (D-034); `react`/`react-dom` stay explicit
because the project owns the single React instance (§3). Everything else moves behind a Facilis
package: `zod` → `@facilis.dev/core/zod`; `drizzle-orm` (operators and `pg-core`) →
`@facilis.dev/db/pg-core`; `@simplewebauthn/browser` → `@facilis.dev/auth/browser`;
`react-router-dom` → `@facilis.dev/app`; `@base-ui/react`, `clsx`, `tailwind-merge`,
`class-variance-authority`, `lucide-react`, `sonner`, the Geist fontsource packages and
`tailwindcss` → `@facilis.dev/frontend`; `@vitejs/plugin-react`, `@tailwindcss/vite` →
`@facilis.dev/vite`; `nitro` → the required peer of `@facilis.dev/nitro` (npm ≥ 7 and pnpm's
`auto-install-peers` install it); `@electric-sql/pglite` → a dependency of `@facilis.dev/db`.

Two rules make the surface checkable rather than aspirational. **Declared = imported**: an example
declares what it imports, or a peer/binary it must provide — today `todo-app` declares
`@facilis.dev/analyze`, `@electric-sql/pglite` and `@facilis.dev/storage` and imports none of
them. **The manifest is the contract**: the static path's drop-list (`EXAMPLE_ONLY_DEV_DEPENDENCIES`,
`ide/src/facilis/static-files.ts:28`) and its `catalog:` filter are data with a test, not a `Set` in
source, because a new devDependency silently ships otherwise; a generated manifest never takes a
version from a catalog.

**2. Naming and scope of the three packages that carry the surface.** The names are fixed here so
the children cannot reopen them.

- **`@facilis.dev/frontend`** — a dependency and CSS surface, not a component kit. It depends on
  `@base-ui/react`, `clsx`, `tailwind-merge`, `class-variance-authority`, `lucide-react`,
  `sonner`, the two Geist fontsource packages and `tailwindcss`; its root exports the surface the
  examples use (`cn`/`cva`, icons, the toast primitive, the Base UI parts) and `./styles.css`
  carries `@import "tailwindcss"` plus the `@source` registration Tailwind v4 needs. The
  shadcn-style components stay copied into `src/components/ui` and owned by the project (D-090), and
  `@facilis.dev/ui` stays deleted (D-096): the name is new because the thing is a dependency and
  stylesheet surface, and the template guard keeps asserting "no component kit", not "no package".
- **`@facilis.dev/vite`** — the Vite preset: one plugin composing `react()`, `tailwindcss()` and
  `facilis()`, plus the framework defaults every example repeats (`cacheDir: ".vite-cache"`, the
  `~` alias, port 3000/`strictPort`, the `allowedHosts` list). It depends on
  `@vitejs/plugin-react` and `@tailwindcss/vite` at the repo's exact versions; `vite` stays a peer.
- **`@facilis.dev/app`** — the app shell: the router re-export (`react-router-dom` in declarative
  mode; the route table stays project code, `docs/FRONTEND.md` §2) and the `appBasePath()` helper
  that is duplicated in all four examples.

**3. Peer versus dependency for re-exported code.** `react` and `react-dom` are **peers only** —
`^18 || ^19`, optional where the package is usable server-side (the `@facilis.dev/rum` pattern) —
because a Facilis package must never pull a React runtime into a project. Every other re-exported
library is an **exact pinned dependency of its owning package**, never a range and never declared
again by the project, which is also what keeps a single copy of the duplicate-sensitive ones (the
router, Base UI, sonner). The coupling is stated in advance: **a major of a re-exported library is a
breaking change of the Facilis package** — for a 0.x package, a minor bump (0.1.x → 0.2.0) — and it
ships through the committed-version and minimum-table path (D-166/D-198), so projects pinned below
block and are offered the upgrade. A library's major is never hidden inside a Facilis patch.

**4. Subpath re-exports are allowed, under four rules.** `@facilis.dev/core/zod`,
`@facilis.dev/db/pg-core` and `@facilis.dev/auth/browser` are the first three.

1. Each is an explicit `exports` entry whose publish rewrite resolves to `dist/*.js` (D-164) and is
   visible in `pnpm publish:dry-run`.
2. The subpath re-exports the **same dependency instance** the package uses — never a bundle, never a
   vendored copy.
3. Client-safe subpaths stay free of server imports, and the import-closure test that guards
   `@facilis.dev/core/i18n` (`ide/src/browser-graph.test.ts`) extends to them: `core/zod` is
   isomorphic, `auth/browser` carries the browser WebAuthn surface and types only (no
   `@simplewebauthn/server`, no `node:`, no db), while `db/pg-core` is server-only. `core/zod` is
   deliberately **not** in the root barrel: the root entry is server-heavy and a client bundle must
   not inherit it.
4. **The analyzer is updated in the same change.** `packages/analyze/src/passes/schema-dsl.ts:25-38`
   classifies by specifier, so `@facilis.dev/db/pg-core` must return `pg-core` for the specifier and
   for its resolved `node_modules` path; otherwise `pgTable` stops being a table builder and the
   schema gate and the D-157 facts quietly empty out. The change carries a fixture whose
   `db/schema.ts` imports the subpath, proving the table facts are unchanged. General rule: a Facilis
   subpath is never the only route to a specifier the analyzer classifies.

**5. Tooling binaries: decided, not deferred — they stay direct.** `typescript`, `vitest` and
`oxlint` remain declared because pnpm links binaries from direct dependencies only and the examples'
scripts are part of the template contract (`vite dev`/`vite build` too). An owned
`facilis typecheck|test` runner is a separate contract with its own SPEC section; this epic does not
ship one, and the exception table above names it as the retirement condition.

**6. Tailwind version ownership.** `@facilis.dev/frontend` owns `tailwindcss` (exact, today 4.3.5)
and its `./styles.css` is the only route to the `@import "tailwindcss"` the project's stylesheet
reaches; `@facilis.dev/vite` owns `@tailwindcss/vite`. The IDE build derives the
`@tailwindcss/oxide-wasm32-wasi` pin from the frontend package's committed `tailwindcss` version —
the same build-time read that compiles `__FACILIS_MINIMUM_PACKAGES__` (D-198) — instead of from the
example's devDependency (`ide/src/facilis/template-files.ts:42-48`), and the generated project still
receives the wasm binding in its `devDependencies` at exactly that version (D-090). One test asserts
the three agree, so the version has one source of truth instead of two (`project-files.test.ts:80`
hardcodes `4.3.5` next to the example today).

**7. The docs example keeps its Markdown pipeline.** `marked` and `@mdx-js/mdx` stay in `docs-app`
because SPEC v1.39 keeps that pipeline example-local; promoting it is a contract change of its own,
with the same analyzer and guard treatment as any other owned library.

**8. What enforces the list.** A test, because a decision without a gate decays: #359 adds one
allowlist constant beside the manifest tests (`ide/src/facilis/`), each entry carrying its reason and
its retirement condition, and it reads the four examples and both generated manifests **and** scans
the examples' sources for bare imports — "installed transitively but imported directly" breaks
pnpm's isolated layout even when the manifest looks clean. The red-green probe is part of that PR: an
unapproved dependency and an unapproved bare import each turn it red.

**Rejected alternatives.** *Keep every dependency direct and document the list*: the install surface
stays the project's, duplicate instances stay possible, and nothing fails when it grows back. *One
`@facilis.dev/framework` barrel that re-exports everything*: a client bundle would inherit
server-heavy entries (zod through the core root, db through the analyzer), which is exactly the
failure D-232 and the browser-graph test exist to prevent. *Reuse the `@facilis.dev/ui` name for the
frontend surface*: the name means "component kit", the kit is deleted (D-096), and reusing it invites
components back in through the front door. *Vendor the libraries into the Facilis packages*: two
React copies and two schema instances, and D-166 removed vendoring for this reason. *Ship an owned
`facilis typecheck|test` runner now*: it is its own contract and would gate every child of the epic
behind work nobody scoped.

**Consequences.** Epic #347's children implement in order: #354 the frontend surface, #355 the Vite
preset, #356 the app shell, #357 the three subpaths with the analyzer mapping, #358 the manifest
cleanup, #359 the guard. Until #358 lands the examples still carry the pre-decision entries — the
contract above is what the guard measures, and the SPEC states it (§2.1, §4.2, §5.1–§5.3,
`docs/FRONTEND.md`). The residual risk is coupling, not ambiguity: a library major becomes a Facilis
release, and the analyzer mapping is the sharp edge — the fixture is what keeps it from silently
emptying the schema facts.

## Verification

```
pnpm lint          # scripts/check-decisions.mjs validates this file
pnpm decisions:index
```

Both run on the epic branch; the code that implements the decision lands in the children's commits,
each with its own gate set.

Written by an AI agent on behalf of @kele23
