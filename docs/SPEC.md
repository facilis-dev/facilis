# 📘 Facilis — Full Specification

**Version:** 1.63 (Client security surface, D-20261206)
**Status:** Phases 0–4 are complete and verified (headless suites + the browser harness, `pnpm ide:smoke`); Phase 5 is retired (D-131) and Phase 6 (polish + demo) is in progress; Phase 7+ is the post-MVP backlog. The current state is in [`STATUS.md`](./STATUS.md); the phase table is §12.
**Purpose:** Single source of truth for development

**Changelog:**

- v1.63 — The **client surface** (D-20261206, epic #312): browser capabilities are declared at two
  levels — project policy `client.capabilities[{ kind, reason }]` in `facilis.config.ts` and the
  call site `requestClientCapability(kind, { reason, request })` from `@facilis.dev/core/client` —
  for the closed v1 set (camera, microphone, geolocation, notifications, clipboard-read,
  clipboard-write). `@facilis.dev/analyze` classifies every use as standard/declared/undeclared/
  unknown, a production build fails closed on undeclared/unknown, the runtime emits one
  `ClientCapabilityOutcome` per request, and `security-surface.json` gains an additive `client`
  section under version 1. A declaration is disclosure, never authorization. The validator gains
  rule 25 `client-surface-declared` (25 rules) and `confirmedClientSurface: true` on the confirmed
  retry. §8.9 follows.
- v1.62 — Project introspection is analyzer-only: `/__facilis/manifest` and
  `/__facilis/manifest/revision` are retired (D-20261218-retire-the-manifest-endpoint), the IDE
  panels and AI tools read `@facilis.dev/analyze` facts, `/__facilis/health` stays the dev
  liveness/revision probe, and boot warnings are operator log lines. The manifest builder,
  section/summary contracts and framework-version virtual exports leave the packages. The
  native OpenAPI document moves to `/__facilis/openapi.json` and `GET /__facilis/probe` is the
  production liveness probe (§6.11, D-20261218-framework-probe-and-openapi-path). §6, §7.3, §8.5,
  §9.3 and §11.4 follow.
- v1.61 — The examples declare only the framework packages, `react`, `react-dom` and `vite`
  (epic #347, issue #358). `nitro` leaves every example because `@facilis.dev/nitro` declares it a
  **required** peer (npm ≥ 7 installs it) and `@electric-sql/pglite` leaves because
  `@facilis.dev/db` owns the engine: an entry a Facilis package already carries is a second
  instance, not a declaration. `oxlint` and the per-example `lint` script leave too — the root
  `pnpm lint` already walks `examples/` — so the exception list shrinks to `typescript`,
  `vitest`, `@types/react`/`@types/react-dom` and the docs example's Markdown pipeline. The
  generated manifests follow: starter 16 → 13 entries, todo 20 → 17, docs 14 → 13, showcase
  12 → 11 (at the epic's filing: 29, 32, 18, 16). §4.2 follows.
- v1.60 — `@facilis.dev/app` is the app shell (epic #347): the router re-export and the one
  `appBasePath()` implementation. The root entry re-exports `react-router-dom` v7's declarative
  surface verbatim (`BrowserRouter`, `Routes`, `Route`, `Navigate`, `Outlet`, `Link`, `NavLink`,
  `StaticRouter`, the location/navigate/param hooks and their types) — the same bindings, so
  context, navigation and hydration are unchanged — and owns the `/preview/<port>` helper the
  four examples had copied. A project imports it and no longer declares the router; `react` and
  `react-dom` stay optional peers, `react-router-dom` an exact pinned dependency. The analyzer
  classifies `@facilis.dev/app` as the router wherever it classified `react-router-dom` (route
  table, screens, render guards), so a generated project keeps its graph facts. §4.2, §5.14 and
  docs/FRONTEND.md §2 follow.
- v1.59 — `@facilis.dev/vite` is the Vite preset (epic #347): one plugin in `vite.config.ts`.
  `facilis()` composes the Tailwind v4 layer, the framework's Nitro mount and React; `staticApp()`
  in `@facilis.dev/vite/static` does the same without the Nitro mount and composes the project's
  `prerender()` pass. Both return the framework defaults a project would otherwise repeat
  (`cacheDir: ".vite-cache"`, the `~` alias, port 3000 and the dev vhosts), and a project keeps
  only its own overrides. The four examples name one plugin and no longer declare
  `@vitejs/plugin-react`, `@tailwindcss/vite` or `tailwindcss`; the generated manifest carries the
  preset as a build dependency, and the IDE reads the `@tailwindcss/oxide-wasm32-wasi` pin from
  the framework manifests instead of the example's devDependency — one number, and a drift between
  the frontend package and the preset fails the build. §5.6, §5.13, Appendix E and
  docs/FRONTEND.md §12 follow.
- v1.58 — `@facilis.dev/frontend` ships the UI stack's dependency and stylesheet surface
  (epic #347). The root entry re-exports `cn`/`clsx`/`twMerge`/`cva`, the Base UI parts the
  templates copy (under a `Base` prefix), the icon surface and the toast hooks; `./styles.css`
  is the single route to the Tailwind import, the Geist fonts, the `data-theme` dark variant and
  the `@utility` hooks, and its `@source "./dist"` is what keeps the package's own utilities in
  the emitted CSS — Tailwind v4 does not scan `node_modules`. The four examples no longer declare
  any UI library, the `cn()` copy or the font packages; §5.12 and docs/FRONTEND.md §1/§5 follow.
- v1.57 — The examples' dependency list is the product's install surface
  (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface, epic #347). A generated project declares only `@facilis.dev/*`,
  `react`, `react-dom` and `vite`, plus a closed exception list — `typescript`, `vitest`,
  `oxlint`, `@types/react`/`@types/react-dom` and the docs example's Markdown pipeline — where each
  entry names the change that retires it; every other third-party library is owned by a Facilis
  package and reached through its entry point or a subpath (`core/zod`, `db/pg-core`,
  `auth/browser`). `@facilis.dev/frontend` owns the UI stack and the Tailwind version,
  `@facilis.dev/vite` the Vite preset and `@facilis.dev/app` the router, and a Facilis subpath that
  re-exports a specifier the analyzer classifies carries its class in the same change. §2.1, §4.2,
  §5.1–§5.3, §5.7 and `docs/FRONTEND.md` follow; the epic's children #354–#359 implement it.
- v1.56 — The `users` policy requires an identity, and authentication reads are a definer
  surface (D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation, issue #340).
  `users_tenant_access` now also requires `app.user_id`, so an anonymous `ctx.db` read returns
  zero rows. The session middleware cannot satisfy that before it knows who the caller is, so the
  read moves to two narrowly scoped `SECURITY DEFINER` functions —
  `public.facilis_session_identity(p_hash)` and `public.facilis_token_identity(p_hash)`, closed
  search path, `PUBLIC` revoked, `facilis_app` execute — that return exactly the identity row a
  cookie/Bearer hash names; the scope for the rest of the request is then built from it.
  `ensureIdentityFunctions(db)` provisions them (dev boot after the reconcile and `ensureAppRole`,
  the operator in production, POSTGRES §4). Password login and the registration duplicate check
  run their pre-session reads in `ctx.sudo({ actor: "system:auth" })`; the session creation after
  login, the TOTP/passkey second step and the SSO callback stay explicit elevations; the boot
  service-account resolution reads through the same surface. §5.3/§8.4.5/§8.4.6 follow.
- v1.55 — TOTP is the second factor for password logins
  (D-20261211-totp-is-the-second-factor-for-password-logins-a-passkey-is-enough). `auth.totp`
  (default disabled; the starter template enables it) adds the framework-owned
  `/api/auth/totp/**` namespace (`/enroll/start`, `/enroll/confirm`, `/disable`, `/verify`,
  `/recover`, `/status`), the RLS-scoped `auth_totp_credentials`, `auth_totp_recovery_codes`
  and `auth_totp_challenges` tables, and RFC 6238 verification (HMAC-SHA1, 6 digits, 30 s step,
  ±1 step). A password login for an account with a confirmed credential answers `{ mfa: "totp" }`
  and a 5-minute single-use challenge instead of a session; a passkey login is never challenged
  and SSO delegates MFA to the IdP. `enforcement: "required"` refuses a password login for an
  account without a confirmed credential with `totp_enrollment_required` (403). Recovery codes
  are ten single-use SHA-256 hashes, returned once at confirmation. Each accepted code claims
  its step in `auth_totp_credentials.last_used_step` (confirmation included), so an observed code
  cannot be replayed on a fresh challenge. §4.2/§5.3/§7.1 follow.
- v1.54 — Passkey enforcement and emailed recovery (D-20261207). `auth.passkeys.enforcement`
  ("off" | "enrolled" | "all") widens the password gate: "enrolled" refuses the password for an
  account that has a credential, "all" refuses it for everyone (such a deployment must provide an
  enrollment bootstrap, e.g. the email link). `auth.passkeys.emailRecovery` adds
  `POST /api/auth/passkey/recover/email` and `POST /api/auth/passkey/recover/email/options`: a
  single-use `sha256(token)` link in the RLS-scoped `auth_passkey_recovery_tokens` table
  (15-minute TTL) is mailed through the D-156 webhook and registers a replacement passkey via the
  existing `/recover/verify`. `GET /api/auth/passkey/config` exposes the public policy slice, the
  SSO callback applies the same policy (`sso_passkey_required`), and
  `passwordLoginAllowed(user, policy)` accepts the policy object (default "off" keeps the old
  behaviour). §4.2/§5.3/Appendix B follow.
- v1.53 — Passkeys are a framework auth method (D-20261206). `auth.passkeys` (default
  disabled; the starter template enables it) adds a WebAuthn first-factor credential: the
  framework-owned `/api/auth/passkey/**` namespace (registration, login, credential management,
  passkey-only activation, recovery codes), the `auth_passkeys`, `auth_passkey_challenges` and
  `auth_passkey_recovery_codes` tables plus `users.passkey_only`, all RLS-scoped. Passkeys are
  additive by default; passkey-only is per user, opt-in and requires recovery codes. The
  template's password login calls `passwordLoginAllowed()` and the SSO callback refuses a
  passkey-only account with `sso_passkey_required`. §4.2/§5.3/Appendix B follow.
- v1.52 — A project's app session survives a kernel restart (D-20261129-a-projects-app-session-survives-a-kernel-restart, issue #250). The IDE
  snapshots the kernel's cookie jar per project and per port in `.facilis/session/cookies.json`
  and the preview Service Worker replays it on the request (§10.7), so reopening a project after
  a reload keeps the generated app logged in; a missing or corrupt snapshot is logged out, not a
  boot error. No route, table or validator rule changes.
- v1.51 — The IDE's egress seam stays out of app config (D-232/D-233, issue #267). The two
  bridge strings D-229 defines moved to `packages/core/src/egress-origin.ts`, exported as
  `@facilis.dev/core/egress-origin`: an import-free module the IDE reads instead of the root
  barrel, whose `route.ts`/`sudo.ts` re-exports reach `@facilis.dev/db` and pulled Drizzle and
  Node builtins into the Vite dev graph. `ide/src/browser-graph.test.ts` walks the IDE's import
  closure and fails on any reachable `packages/db` module, unresolved framework specifier or
  `node:` value import. A boot also ignores the framework-injected environment names
  (`FACILIS_IDE_ORIGIN`) the way it already ignores the build-only switches, so an IDE preview
  no longer dies on `FATAL runtime env … no runtime key`. §5.1/§7.1 follow.
- v1.50 — The assistant's typecheck tool (D-230, #257). The PTC surface gains `typecheck()`: one
  fixed compiler run (`tsc --noEmit -p tsconfig.json`, cwd the project root) over the kernel's
  spawn channel, capped at 20 s and killed on abort, returning `{ ok, errors, truncated }` (the
  first 50, project-relative, secret-redacted) or `available: false` with a reason. No
  caller-controlled binary or flags, no project scripts, no tests, no network; a check that did
  not run is never reported as clean. §9.5 follows.
- v1.49 — A declared egress bridge for server-side calls (D-229). `facilis.config.ts` gains an
  `egress` section: `enabled` (default false) and `targets[]` (`id`, `origin`, `methods`,
  `headers`), the only hosts, methods and headers the dev-only bridge may touch. In `serve` mode
  `@facilis.dev/nitro` registers a runtime plugin that rewrites a matching server-side `fetch` to
  the IDE origin's `/__facilis/dev/egress/<target-id>/<path>`; a production build installs nothing
  and calls the target directly. The IDE mounts the matching stateless handler (same contract as the
  git proxy, D-079/D-208) only where the deployment's `network.egress` allows it. §7.1/§8.5/§11.4
  follow.
- v1.48 — The declared security surface (D-226, epic #228). Every capability outside the standard
  wrapper is declared in code with a non-empty reason: `defineRawRoute` for raw routes,
  `defineServerExtension` for plugins/middleware/modules/tasks, `rawSql: { reason }` and
  `ctx.rawDb({ reason })` for database escapes, and a `// dynamic-code: <reason>` marker for
  `eval`/`new Function`/computed `import()`. `event.context.facilis.db` is removed: the root client
  travels through core's private WeakMap and only the wrapper reads it. The Nitro module mounts only
  declared project files (everything else answers 404) and the production build fails on
  undeclared/unknown surfaces; the deploy artifact `security-surface.json` (version 1, deterministic)
  is written next to the server and served to the IDE by `/__facilis/security-surface.json`. AI
  patches declare and then ask: `ValidationResult.surfaceRequests` pauses the write for an editable
  confirmation. The validator gains rule 24 `surface-declared` (24 rules at the time). §5.1/§5.6/§7.4/§7.6/§8.2/§8.9/§9.3
  follow.
- v1.47 — Deployment values are `runtime` and `public` sections of `facilis.config.ts` (D-224).
  The file belongs to the app: every key is declared with a literal value or, for the server surface
  only, `{ secret: true }` (the source is the environment, never a value). `runtime` is read at boot
  and overridden by `FACILIS_<KEY>`; `public` is baked into the client bundle at build and overridden
  by `FACILIS_PUBLIC_<KEY>` only then. Each flat key maps to exactly one variable, so no name is
  computed from a nested path. The framework merges no defaults: it exports canonical values for the
  generator and the missing-key message only. A key read but not declared, declared without a value, or
  required by a system package and absent from the file is an analyzer error
  (`runtime-key-undeclared` / `-unset` / `-missing`, plus `-server-only` and `-unused`); every package
  exports its `runtimeRequirements` and a gate holds the examples and the IDE template to them. Secrets
  resolve to a `SecretString` box. Other sections stay build-time: a `FACILIS_*` name that maps to no
  `runtime` key is a fatal boot error, except the build-only allowlist (`FACILIS_DEV_METRICS`,
  `FACILIS_TELEMETRY_FE`). `db.mode`, `logging.level`, `logging.trustProxy` and
  `storage.driver|bucket|region|endpoint|forcePathStyle` move into `runtime`;
  `FACILIS_TELEMETRY` is renamed `FACILIS_TELEMETRY_ENABLED`; no alias is kept. The resolved objects are
  `ctx.runtime` in a request, `runtimeEnv()` elsewhere and `publicConfig()` in the client.
  `VITE_*` stays Vite's passthrough for third-party libraries and a read in project code warns
  (`vite-env-direct`). §7.1/§7.4/§8.4.6 follow.
- v1.46 — Dynamic `t()` keys and locale parity are warnings (D-218, issue #176). The
  analyzer now keeps a `dynamicTranslationCalls` fact for a `t()` argument that is an
  identifier, a call, a concatenation or a template literal with expressions, and reports
  `i18n-dynamic-key` because the key cannot be verified; literal strings and
  expression-free templates stay ordinary `translationCalls` and never warn. The locale
  pass also reports `i18n-locale-parity` once per key/direction when a key in
  `locales/en.json` is missing from a secondary `locales/*.json` (or vice versa); malformed
  catalogues keep their single existing warning and are skipped. Rule 13
  `i18n-keys-registered` carries both warnings over the effective post-patch facts, so the
  validator stays at 23 rules. The shipped examples produce dynamic-key warnings only
  (parity is clean) and no errors.
- v1.45 — Import cycles are reported as warnings (D-217, issue #175). The analyzer computes
  the strongly connected components of the project's static import/re-export graph and reports
  `import-cycle` once per component with a representative closed path (capped at 8 entries);
  a self-import counts as a one-node cycle. Framework and `node_modules` overlays are
  excluded. The diagnostic is warn-only: no AI validator rule is added (§9.3 stays at 23
  rules) and the shipped examples stay cycle-free.
- v1.44 — The IDE warns when code outside the kernel bridge touches OPFS directly (D-216, issue
  #174). An oxlint override for `ide/**/*.{ts,tsx}` restricts `navigator.storage.getDirectory`,
  `showDirectoryPicker` and the File System handle calls (`getDirectoryHandle`,
  `getFileHandle`, `createWritable`); `ide/src/vv/**` is the pinned exemption, so the kernel
  bridge keeps driving the mirror (invariant 7). The restriction is warn-only, adds no analyzer
  pass and no validator rule (§9.3 stays at 23 rules), and leaves the raw-client ban intact.
- v1.43 — A project route may not shadow a framework-owned path (D-215, issue #173). The
  analyzer derives each route's path from the Nitro file-router facts and reports
  `reserved-route-prefix` for a route under `/__facilis/**` (health, production probe,
  native OpenAPI document, dev consoles, telemetry), the OpenAPI facade, the SSO namespace
  (`/api/auth/sso/**`) or the token
  endpoint (`/api/auth/token`); a route file under `server/{routes,api}/__facilis/**` fails on
  its location too. The pinned list is derived from `@facilis.dev/nitro`'s route constants and
  drift-guarded by a test; `/api/files/**` and `/api/jobs/**` stay the app's own trees because
  the framework registers no handler there, so the shipped apps are untouched. The AI validator
  gains rule 23 `reserved-route-prefix`, and `routes-gate.test.ts` adds failing/passing
  fixtures plus the shipped-example assertion. §8.6/§9.3 follow.
- v1.42 — Literal raw-SQL writes to seed-only auth tables are flagged (D-214, issue #172). The
  analyzer records the literal SQL of `db.execute` (string/template, including inside
  `ctx.sudo`) and reports `raw-sql-system-write` when an INSERT/UPDATE/DELETE/DDL
  targets `role_permissions`, `roles`, `user_roles` or `sessions`; dynamic/interpolated SQL is
  skipped (the runtime audit remains the authority), SELECT via `sudo` is legitimate, and
  framework seed code is exempt. The AI validator gains rule 22 `raw-sql-system-table-write`,
  and `routes-gate.test.ts` adds failing/passing fixtures plus the shipped-example assertion.
  §8.6/§9.3 follow.
- v1.41 — Handwritten routes are gated like AI writes for invariants 3 and 5 (D-213, issue
  #171). `routes-gate.test.ts` now also fails a shipped route that reads `body`/`form`
  without declaring the matching schema (a body-less GET stays exempt) and a route that imports
  a raw database client; the raw-client module list is one shared analyzer export consumed by
  the gate and AI rule 9. `.oxlintrc.json` bans those entrypoints with the built-in
  `no-restricted-imports` outside `packages/db`, while `drizzle-orm` operators and
  `drizzle-orm/pg-core` table builders stay allowed. §8.6/§9.3 follow.
- v1.40 — Every project table declares its access class (D-211, issue #169). Invariant 4
  (D-136) is now statically enforced beyond rule 10's scoped tables: a project `pgTable`
  needs `.enableRLS()` plus a policy set, or an explicit `// system-only` comment on the
  line above its declaration. The analyzer reads the marker from parser comments
  (`TableFact.systemOnly`) and reports `table-class-declared` (error) /
  `table-rls-no-policies` (warning); an unreadable marker warns, never guesses an error.
  `schema-gate.test.ts` gates the examples (D-154 pattern) and the AI validator gains rule 20
  `table-class-declared`. Framework re-exports stay exempt; `ensureAppRole` and the runtime
  grant boundary are unchanged. §8.4.6/§8.6/§9.3 follow.
- v1.39 — The template registry gains the documentation-site kind (`examples/docs-app`,
  manifest id `facilis-docs`; D-168, issue #163): a static Vite + React + Tailwind site whose
  pages are Markdown/MDX files under `src/content/docs/`, with a content-tree sidebar,
  prev/next links and per-page tables of contents. The content pipeline (frontmatter schema,
  file-derived docs routing, render-time Markdown/MDX evaluation) is an example-local
  convention, not a framework contract; the prerender declaration surface is unchanged
  (D-202). §4 layout and the §4.2 note follow.
- v1.38 — Clarify the static template's `package.json` (§4.2 note): no `@facilis.dev/*` runtime
  dependency, but one build-time-only prerender plugin devDependency (D-202/D-168 amendment;
  issue #86). The examples now declare prerendered routes: showcase `/` + `/contact`, todo
  `/public-stats` (a new `permission: []` RLS-scoped read).
- v1.37 — Route-level prerendering + hydration is a contract (D-202, epic #79, issue #81).
  An opt-in allowlist of public/static pages: an in-process `closeBundle` pass in `facilis()`
  (Arm C of the #80 spike) renders the same React tree with `react-dom/static`, writes
  per-route HTML + an XSS-escaped state island + `sitemap.xml` + the `shell.html` fallback,
  and the browser hydrates it (`hydrateRoot`, no refetch-before-hydrate). Eligibility is a
  fail-closed analyzer fact (no session-dependent guard, every called API `permission: []`,
  unknown → ineligible); a declared-but-ineligible route fails the build. Declaration: a
  `prerender` section in `facilis.config.ts` (full-stack) or a build-time-only plugin option
  in `vite.config.ts` (static template, D-168 amended). Dev serves the stored HTML via
  `configureServer` (no Service Worker change); the release artifact stays DB-only.
  §4.2, §5.6, §5.11, §7.1, §8.2, §10.6, §13 + Appendices B/E follow.
- v1.37 — Development version markers and per-package releases (D-20261211). A `packages/` change
  moves only that package, to its next version with a `-dev` suffix; the marker is never
  published (the publish script and the release-tag guard both refuse it) and a release branch
  finalizes the markers it releases. A release tag is `release-YYYYMMDD`, its set is what differs
  from the previous release tag (plus any committed version npm does not serve), and its notes are
  the per-release ledger; publishing skips versions npm already serves, so an interrupted upload is
  completed instead of re-versioned. The hosted IDE is only built from a release tag.
- v1.36 — Packages carry their released version; the IDE enforces a per-package minimum (D-198,
  issue #40). Every `packages/*/package.json` commits the version that package publishes —
  versions may diverge, there is no lockstep. The publish script uploads exactly those versions
  and refuses placeholders or versions already on npm; the release tag names the headline
  version and the release notes carry the full `name@version` ledger. The IDE build reads the
  manifests and compiles `__FACILIS_MINIMUM_PACKAGES__`; new projects pin each framework
  dependency to its own committed version, and opening a project pinned below the minimum
  blocks with an explicit update through the upgrade engine (D-065/D-070) instead of booting.
  Dev builds keep the local route (D-196). §4.2 follows.
- v1.35 — The dev reconcile converges existing-table constraints (D-195, issue #49).
  `liveSchemaSnapshot` reads indexes (including single-expression ones), foreign keys and
  checks from `pg_index`/`pg_constraint`; `planReconcile` adds the missing ones and replaces
  changed same-named constructs (drop + re-add, no data loss), sets or drops column defaults,
  and compares expressions through a shared normalizer. Live-only constructs are never dropped
  without the D-193 consent; unsupported shapes are never rendered. §11.1 follows.
- v1.34 — Rule 11's write scope follows the deployment profile (D-167). `validatePatch`
  gains a `writePolicy` of `"open" | "managed"` and defaults to `managed` (fail-closed);
  rule 11 keeps its id and severity. `managed` is unchanged — the six project roots plus
  `facilis.config.ts` — and never accepts a `.github/workflows` file. `open` allows any
  project-relative path except the install surface (`package.json`, lockfiles, `.npmrc`),
  `node_modules`, the unreviewed VCS/IDE/build state (`.git`, `.facilis`, `dist`, `.turbo`,
  `coverage`) and `AGENTS.md`, so root config (`index.html`, `vite.config.ts`,
  `wrangler.jsonc`) and `.github/**` become writable. The IDE maps the policy from its build
  profile (D-063) and the system prompt states the effective rule. §5.5/§9.3 follow.
- v1.34 — Indici su espressione nello snapshot dichiarato. `IndexSnapshot` rappresenta un
  indice singolo su espressione (`lower(email)`) con `expression`, oltre agli indici b-tree su
  colonne semplici; il generatore lo rende verbatim, quindi un primo artefatto `empty -> declared`
  non fallisce più su `users_email_lower_idx`. Indici parziali, su metodo non btree e misti
  colonna/espressione restano `unsupported` (fail closed). §7.3 follows.
- v1.33 — Generated projects install the published packages (D-166). Every `@facilis.dev/*`
  dependency is an exact version resolved from npm like any other package: the template pins
  each framework dependency to that package's own committed version and the IDE build compiles
  the committed manifests into a per-package minimum (D-198), so the generated tree no longer
  carries `vendor/` tarballs or `scripts/vendor-paths.cjs`, and the IDE no longer inlines package
  bytes into the create request. Publishing rides the IDE deploy workflow instead of a separate
  one: the publish job runs first only when `packages/**` changed (or via the workflow_dispatch
  `publish` input), the publish script verifies the registry, and the build pins the versions it
  just published. §4.1/§4.2 follow.
- v1.32 — Published packages (D-164). The framework packages publish to public npm under the
  organization scope `@facilis.dev`; every `@facilis/*` name in this spec is now
  `@facilis.dev/*` (imports, generated-project template, lockfile). A generated project installs
  them from the registry at the versions committed in the package manifests (D-166/D-198); a dev
  build may vendor the workspace locally instead (D-196). The manifest that reaches npm is staged
  (exports resolve to `dist/`, internal deps are pinned to the release version, no
  devDependencies/scripts). §4 and the package sections follow.
- v1.31 — Job table declarations (D-162). `defineJob` now requires `dbTables` (tables and views by SQL name, `[]` = no relation) and accepts the `rawSql` exception; the old `tables` field is gone. A job attempt runs through the same runtime guard the routes use: an undeclared relation fails closed with `table_not_declared`, `db.execute` without `rawSql: true` with `raw_sql_not_allowed`, and a violation is terminal (not retried, stable code). The sudo audit records the declared set and, on `succeeded`, the observed relations. `@facilis.dev/analyze` reads `server/jobs/**` into `jobs`/`jobRelations` facts with `job-definition`/`job-definition-static` (warnings), `job-table-undeclared`/`job-table-unresolved`/`job-raw-sql` (errors) and `job-table-unused` (warning); `jobs-gate.test.ts` gates the examples (D-154 pattern) and the AI validator gains rule 19 `job-table-declared`. A workflow declares no tables: its surface is derived from the jobs its steps reference (`workflowTables`, `workflow-job-unknown`). §5.6/§7.9/§8.4.6/§9.3 follow.
- v1.30 — Workflows and manual tasks (D-135, D-161). A workflow is a named, ordered chain of job and approval steps in `server/workflows/**/*.ts` (`defineWorkflow`), advanced by a runtime tick over `facilis_workflows` rows, never a job body that waits; a manual step inserts a durable `facilis_tasks` row and the chain suspends until the task's status/decision changes through the app's authorized route (`ctx.tasks.decide`); a rejection either fails the run or continues at a declared forward step (`onReject`), a step may assign its task to a permission, and every transition is a compare-and-set short transaction with boot recovery and cancellation. The server-only `ctx.workflows`/`ctx.tasks` surface has no HTTP endpoint of its own, exactly like `ctx.jobs`. Workflow definitions are also project-graph nodes (D-161): `@facilis.dev/analyze` reads every default export of `server/workflows/**` (name, job/approval steps, assignment permission, forward reject target) into `WorkflowFact`s, and the graph gains a workflow node per definition with its own column and inspector; there is deliberately no Studio tasks inbox tab. §5.6/§7.1/§7.4/§7.10/§8.4.5/§10.2 follow.
- v1.29 — Docs consolidation: phase plans, resolved open questions and the Phase 0 ticket list leave the spec; no contract change.
- v1.28 — Le viste entrano nel project graph (D-160). `@facilis.dev/analyze` produce un nodo `view` per ogni `defineView` (`db/views/**`) con modalità invoker/definer, permesso e tabelle base dichiarate; una route che dichiara la vista in `dbTables` prende un arco `route-view` (marcato elevato dentro un'elevazione audited) e la vista è collegata alle tabelle base con `view-base`. L'IDE mostra le viste nella colonna dello schema sotto le tabelle, con badge e "usata da N rotte", e l'inspector elenca le rotte. Il contratto del grafo guadagna il nodo `view` e i due tipi di arco; i file di layout restano v3. §10.2/§11.2 follow.
- v1.27 — Il generatore (P2, D-158). `@facilis.dev/core` espone `planSchema(from, to)`: batch SQL ordinati per la fase §2.5 con rischio per batch, lista `destructive`, precondizioni `requires` e problemi solo-macchina; un piano con problemi non produce batch. Lo snapshot dichiarato (§7.3) guadagna PK ordinata, indici, check, unique ed enum, e `isPrimaryKey` copre le PK composte; enum alterati, colonne identity/generated, indici non semplici, PK cambiate, FK pendenti e policy allargate falliscono chiusi. Il renderer orfano e' stato rimosso.
- v1.26 — Il DDL nasce al rilascio, non si scrive a mano (D-158/D-159). La release pipeline genera un artefatto immutabile dal diff fra il tag del rilascio precedente e il tag nuovo, senza accesso al database. The deploy applier D-159 specified was never built and is withdrawn by D-204: applying the artifact to a database is the release environment's/operator's job, and the framework ships no applier — only the generator, the canonical digest, Release Preview and the dev-boot reconcile. drizzle-kit non e' un deploy step ne' una dipendenza runtime. §2/§4.2/§5.2/§5.3/§7.7/§8.3/§8.4.2/§9.3/§11.1/§11.2/§11.3/App. D follow.
- v1.25 — `dbTables` è una dichiarazione applicata (D-157): ogni route dichiara tutte le relazioni che tocca, **tabelle e viste**, e il framework la verifica staticamente (analyzer con follow delle chiamate locali, gate CI, nuova regola 18 `route-table-declared`) e a runtime (guard su `ctx.db` e sulle elevazioni: `table_not_declared`, `raw_sql_not_allowed`); `rawSql: true` è l'unica deroga per `db.execute`, e l'audit delle elevazioni registra le tabelle osservate. §7.4/§8.4.6/§9.3/§11.2 follow.
- v1.24 — Email verification (D-156). `auth.verification` (default disabled) abilita il flusso: la registrazione crea l'account con `users.email_verified_at` NULL e un link monouso (token hashato in `auth_email_verifications`, TTL 24 h), il login del blueprint rifiuta `403 email_unverified` finché l'indirizzo non è verificato, e la route `GET /api/auth/verify-email` consuma il link con un redirect sicuro. La delivery è del deploy (`FACILIS_EMAIL_WEBHOOK_URL`/`_TOKEN`); in `development`/`test` senza webhook il blueprint verifica subito (demo e smoke senza casella). Il link SSO a un account password ora si basa sulla verifica: un account verificato si collega, un account pendente viene reclamato dall'identità verificata con rimozione della password segnaposto (chiude SEC-02 alla radice). §5.1/§5.3/§8.4.4/§4.4/§12 follow.
- v1.23 — Security hardening (review 2026-11-10): email canonica (`normalizeEmail`) e indice unico `lower(email)`, bootstrap del primo admin con token monouso `FACILIS_INITIAL_ADMIN_TOKEN` (D-150); link SSO verso un account password rifiutato di default (dal v1.24 la prova è la verifica email, D-156); throttle per route nel wrapper (`rateLimit`, chiave client address + route, D-152); cap dei byte del body prima del parsing e nuovo codice `payload_too_large` = 413 (D-153); gate CI che esegue l'analyzer sulle route di `examples/` e rifiuta wrapper non valido o `dbTables` assente (D-154). §5.1/§5.3/§7.4/§8.2/§8.4.1/§8.4.3/§8.6/§12 follow.
- v1.22 — Session id memorizzato come SHA-256 (D-144); coda gated da `jobs:read`/`jobs:exec` nelle policy RLS (D-145); rilevamento produzione fail-closed (D-146); SAML richiede `InResponseTo` (D-147); PBKDF2 600k + login a tempo costante (D-148); rate limiter del token endpoint con mappa limitata (D-149).
- v1.21 — Il token endpoint e' rate-limited (D-143). `auth.apiClients.rateLimit` (default `windowMs: 60000`, `maxRequests: 30`) limita gli scambi per client id in una finestra fissa in-process; oltre il budget la route risponde `429 too_many_requests` (nuovo codice della registry chiusa O-002) con `retry-after`, prima di toccare il database, e audita il tentativo. La revoca resta per client: un client revocato invalida client e token in una transazione e non esiste revoca per singolo token. §7.1/§7.4/§8.6 follow.
- v1.0–v1.20 — earlier versions are in the git history; their decisions are in DECISIONS.md.

---

## Table of Contents

1. [Vision & Philosophy](#1-vision--philosophy)
2. [Locked Decisions](#2-locked-decisions)
3. [Architecture Overview](#3-architecture-overview)
4. [Repository Layout](#4-repository-layout)
5. [Facilis Packages](#5-facilis-packages)
6. [Project Introspection and the Dev Control Plane](#6-project-introspection-and-the-dev-control-plane)
7. [Type Reference](#7-type-reference)
8. [Security Model](#8-security-model)
9. [AI Orchestration](#9-ai-orchestration)
10. [Studio (Vivari Fork)](#10-studio-vivari-fork)
11. [Data & Release Tooling](#11-data--release-tooling)
12. [Development Phases](#12-development-phases)
13. [Risks & Mitigations](#13-risks--mitigations)
14. [Acceptance Criteria](#14-acceptance-criteria)
15. [Open Questions](#15-open-questions)

---

## 1. Vision & Philosophy

### 1.1 The Product

**Facilis** is a **static, browser-based low-code framework** where internal team developers:

1. Clone a git repo into a WebContainer IDE (Vivari)
2. Chat with an AI to scaffold Nitro/PGlite/React code that follows strict framework conventions
3. See the project graph and live preview update in real time
4. Preview the schema migration impact before pushing to production

### 1.2 Low-Code, Redefined

"Low-code" here does **not** mean configuration panels and modals. It means:

> **A framework that makes the right way the easy way, so developers write only the unique 20% of their application.**

Pre-constructed elements are **code**: NPM packages that export components, routes, security primitives, and conventions. There are no hidden schemas, no UI-only configuration, no round-tripping from visual to code.

### 1.3 Core Principles

| Principle | Meaning |
|---|---|
| **Code is the source of truth** | The UI visualizes and proposes; the filesystem is authoritative. |
| **Vivari is the OS** | All filesystem access goes through Vivari's VFS. OPFS is a write-behind mirror. Never bypass. |
| **Vite is the runtime** | Nitro v3 runs as a Vite plugin. `vite dev` is the single dev server. One process, one port, one HMR loop. |
| **The analyzer is the projection** | Static project facts come from `@facilis.dev/analyze` over the project's source; nothing is a committed manifest projection. |
| **Security is structural** | `defineAuthorizedHandler` + RLS + Zod. A bug in one layer is caught by the next. |
| **Extensibility via NPM** | Components, resources, and auth flows are standard TypeScript packages. No plugin registry, no manifest file. |
| **Static Studio, zero backend** | The IDE is an SPA served from a CDN. Git is identity. AI is BYO-key. |

### 1.4 MVP Demo

> User opens Studio → picks the empty `starter` template → Vivari boots (`vite dev`) → chat *"make a todo app"* → AI generates files → Vite HMR refreshes → API graph updates → user commits and pushes.

**Target:** working, secure, authenticated todo app in under 3 minutes from the template picker.

---

## 2. Locked Decisions

### 2.1 Stack

| Layer | Choice |
|---|---|
| Backend framework | **Nitro v3** — as a **Vite plugin** (`nitro/vite`) |
| Dev server | **Vite** — `vite dev` is the single entry point |
| ORM | **Drizzle ORM** |
| In-browser DB | **PGlite** (WASM Postgres) |
| Production DB | **PostgreSQL** |
| Frontend | **React 19 + Tailwind CSS v4 + shadcn/ui** (Base UI primitives), with the components copied into the project (template v2, D-090); the stack's dependencies come from `@facilis.dev/frontend` (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface) |
| Validation | **Zod** via `nitro-openapi-schemas` |
| Runtime | **Vivari** (WebContainer) — Vite + Nitro plugin + PGlite in browser |
| API contract | Nitro OpenAPI (`/_openapi.json`), `x-db-tables` extension |
| Studio base | **Fork of Vivari Studio** (MIT-licensed) |

### 2.2 Product Decisions

| Area | Decision |
|---|---|
| **AI role** | Constrained scaffolding: generates code that obeys framework contracts. Never reinvents primitives. |
| **AI mode** | PTC tool runtime: the model writes one JavaScript program per step against a tool registry that is read-only except for the validated write tools (D-101/D-103, D-181); every source write passes the 25 rules before it touches the VFS |
| **Persistence** | Git (remote) = source of truth; OPFS = write-behind mirror via Vivari |
| **Git auth** | GitHub: OAuth device flow (D-082); GitLab/Gitea/Forgejo: PAT or account password (D-081); token per operation, nothing stored |
| **Studio** | Static SPA, no backend, no accounts (git = identity) |
| **LLM** | BYO key, direct browser → provider |
| **Source of truth** | Code only. Visual layer is read-only projection. |
| **Multi-project** | One project per browser tab; opening the same project in a second tab is refused (D-033) |
| **Multi-tenancy** | Full RBAC per generated app |
| **Role model** | App roles only (defined in config, expanded to permissions). **No Postgres roles.** |
| **Schema DDL** | Never authored (no AI, no user). The release pipeline generates an immutable artifact from the previous-release-tag → new-tag diff, with no database access (D-158); applying the artifact to a database is the release environment's/operator's job — the framework ships no deploy applier (D-204). |
| **Deploy** | No deploy applier ships (D-204 withdraws the unimplemented D-159 CLI/ledger): applying the immutable release artifact, hosting and backups are the release environment's/operator's job. |
| **i18n** | From day one. Message keys everywhere. API returns codes. |

### 2.3 Framework Config Decisions

- `release.ref` — configurable per project, defaults to `origin/main`
- `facilis.config.ts` — lives at repo root, committed; the **only** project config (framework sections plus optional Nitro options)
- Git credential — GitHub signs in with the OAuth device flow; other hosts take a PAT (or an account password where allowed). Per operation, never sent to the LLM
- Migration ordering — derived from the release tag pair and the fixed statement phases; nothing is authored, so there is no ordering conflict to resolve (D-158)
- Roles & permissions — **declared in `facilis.config.ts`**, materialized as seed statements in the release artifact (D-158); applying them is the release environment's/operator's job (D-204)
- Nitro config — the optional `nitro` section of `facilis.config.ts`; `@facilis.dev/nitro` owns the framework defaults (`serverDir: "./server"`, `experimental.openAPI: true`) and `facilis()` mounts Nitro (D-034)
- Dev egress — the optional `egress` section declares the backends a server-side `fetch` may reach in the preview; the bridge is installed in dev only and a production build contains none (D-229)

---

## 3. Architecture Overview

### 3.1 System Diagram

```
┌──────────────────────────────────────────────────────────────┐
│  Static SPA on CDN (COOP/COEP headers required)              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  Facilis Studio (forked from Vivari Studio)            │  │
│  │  ┌──────────────────────────────────────────────────┐  │  │
│  │  │  IdeController (imperative core)                 │  │  │
│  │  │  ├── Monaco models, tabs, terminals              │  │  │
│  │  │  ├── KernelBridge (VFS access)                   │  │  │
│  │  │  ├── ScmSession (isomorphic-git on VFS)          │  │  │
│  │  │  └── applyPatch(), openProject(), closeProject() │  │  │
│  │  └──────────────────────────────────────────────────┘  │  │
│  │  ┌──────────────────────────────────────────────────┐  │  │
│  │  │  React Chrome                                    │  │  │
│  │  │  ├── Explorer / Editor / Terminal / Preview      │  │  │
│  │  │  ├── [NEW] ChatPanel (AI)                        │  │  │
│  │  │  ├── [NEW] ProjectGraphPanel (AST)               │  │  │
│  │  │  ├── [NEW] DataExplorerPanel                     │  │  │
│  │  │  ├── [NEW] ReleasePreviewPanel                   │  │  │
│  │  │  └── [NEW] ProjectSwitcher (Home.tsx extension)  │  │  │
│  │  └──────────────────────────────────────────────────┘  │  │
│  ├────────────────────────────────────────────────────────┤  │
│  │  Vivari Kernel                                         │  │
│  │  ├── FS Worker (Rust/Wasm VFS) ← single source of truth│  │
│  │  ├── opfs-persistence.js (write-behind mirror)         │  │
│  │  ├── Vite dev server  ◄── SINGLE PROCESS               │  │
│  │  │   └── Nitro via facilis() (routes, OpenAPI, SSR)    │  │
│  │  └── PGlite (WASM Postgres, RLS-enabled)               │  │
│  └────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────┘
             │
             ├── isomorphic-git ──→ GitHub / GitLab (PAT)
             └── HTTPS ──→ LLM provider (BYO key)
```

### 3.2 Key Abstractions

| Layer | Responsibility |
|---|---|
| **Vivari VFS** | Authoritative filesystem. All reads/writes flow through `kernel.fs`. |
| **OPFS** | Mirror persisted by `opfs-persistence.js`. Not accessed directly by Studio. |
| **Vite** | The dev server. Serves the React client with HMR, runs Nitro as a plugin, exposes a single origin for preview. |
| **Nitro plugin** | Mounted inside Vite. Serves API routes, generates OpenAPI, runs the server code in an isolated worker. |
| **`@facilis.dev/analyze`** | Static project facts (routes, schema, config, i18n, graph, diagnostics), consumed by the IDE and the AI validator. |
| **`/_openapi.json`** | Nitro-generated OpenAPI 3.1.0 spec, enriched with `x-db-tables` / `x-db-columns` / `x-permission`. |
| **`@facilis.dev/*` packages** | The framework itself. Installed in every generated project. |

### 3.3 Data Flow: AI Patch → Preview

```
User chat ──→ AI (BYO key) ──→ AIResponse (JSON)
                                    │
                                    ▼
                             Patch Validator
                                    │
                              (ok)  │  (errors) ──→ Retry (until valid)
                                    ▼
                        IdeController.applyPatch()
                                    │
                                    ▼
                        kernel.writeFiles(files)
                                    │
                                    ▼
                             Vivari VFS
                                    │
                    ┌───────────────┼───────────────┐
                    ▼               ▼               ▼
              Vite HMR        Nitro worker     OPFS mirror
              (client)        reload (server)
                    │               │
                    ▼               ▼
              Preview updated   Analyzer re-reads the VFS
                                    │
                                    ▼
                             Visualizer updates
```

---

## 4. Repository Layout

### 4.1 Monorepo (framework + studio)

```
/
├── packages/
│   ├── core/                 @facilis.dev/core
│   │   ├── src/
│   │   │   ├── config.ts             defineConfig()
│   │   │   ├── route.ts              defineAuthorizedHandler()
│   │   │   ├── project-types.ts      shared route/block/locale types
│   │   │   ├── i18n.ts               t(), catalog registry
│   │   │   ├── schema-plan/          release-time schema-diff generator (planSchema, D-158)
│   │   │   ├── release.ts            ReleasePreview types
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   ├── db/                   @facilis.dev/db
│   │   ├── src/
│   │   │   ├── client.ts             Drizzle + PGlite adapter
│   │   │   ├── policy.ts             drizzle-policy wrapper
│   │   │   ├── rls.ts                RLS policy helpers rendered into the artifact
│   │   │   ├── schema-digest.ts      canonical schema digest (D-158)
│   │   │   ├── schema-drift.ts       typed live-vs-declared drift
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   ├── auth/                 @facilis.dev/auth
│   │   ├── src/
│   │   │   ├── middleware.ts         session middleware
│   │   │   ├── session.ts            Lucia-style sessions
│   │   │   ├── rbac.ts               hasPermission(), expandRoles()
│   │   │   ├── db.ts                 users, sessions, roles, role_permissions, user_roles schema
│   │   │   ├── seed.ts               generates role seed from config
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   ├── storage/              @facilis.dev/storage (D-053)
│   │   └── src/              content-addressed blobs, local + S3-compatible drivers, signed tokens
│   │
│   ├── time/                 @facilis.dev/time (D-056)
│   │   └── src/              Intl formatting, calendar days, DST-aware day bounds
│   │
│   ├── i18n-db/              @facilis.dev/i18n-db (D-057)
│   │   └── src/              translated content fields + optional catalogue overlay
│   │
│   ├── analyze/              @facilis.dev/analyze (D-092)
│   │   └── src/              AST facts: routes, jobs, views, workflows, schema, i18n, project graph
│   │
│   ├── ai/                   @facilis.dev/ai
│   │   ├── src/
│   │   │   ├── validator.ts          25-rule patch validator (D-101/D-103)
│   │   │   ├── rules/                one module per rule
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   └── nitro/                @facilis.dev/nitro (Vite plugin + Nitro module)
│       ├── src/
│       │   ├── vite.ts                exports facilis() Vite plugin
│       │   ├── module.ts              Nitro module (setup hook)
│       │   └── runtime/
│       │       ├── routes/
│       │       │   ├── __facilis/
│       │       │   │   └── health.get.ts
│       │       │   └── dev/
│       │       │       ├── query.post.ts     (query preview)
│       │       │       └── schema.get.ts     (schema introspection)
│       │       ├── collectors/
│       │       │   ├── config.ts
│       │       │   ├── routes.ts
│       │       │   ├── schema.ts
│       │       │   ├── i18n.ts
│       │       │   └── revision.ts
│       │       └── virtual/
│       │           ├── openapi.ts
│       │           └── config.ts
│       └── package.json
│
├── ide/                      Facilis IDE app (fork of Vivari's packages/studio)
│   ├── src/
│   │   ├── components/       (existing + new panels)
│   │   ├── vv/               (IdeController — extend)
│   │   └── ...
│   └── vite.config.ts        (COOP/COEP headers)
│
├── vendor/
│   └── vivari/               our Vivari fork (kele23/vivari) — git SUBMODULE pinned to facilis/main
│                             (upstream v1.14.1 + the fork's notes, gitlink
│                             aef6582; MIT, never edited here; D-030)
│       ├── packages/         core, kernel-host, runtime, protocol, vfs, codec, crypto, …
│       ├── scripts/          in-browser npm/pnpm vendoring harnesses
│       └── README.md         (in vendor/) provenance, patch set and submodule update recipe
│
├── examples/
│   ├── todo-app/             full-stack template source (v2: Tailwind + shadcn copy-in
│   │                         components, D-090) + Phase 1 acceptance app
│   ├── showcase-app/         static template source (Vite + React + Tailwind, no backend,
│   │                         D-168)
│   ├── docs-app/             documentation-site template source (Markdown/MDX content
│   │                         pipeline, static, D-168, issue #163)
│   └── starter-app/          empty full-stack template source (standard login only, D-168)
│
├── spikes/                   throwaway feasibility spikes (never shipped; absent when none is active)
├── scripts/                  repo gates (file-length ratchet) + scripts/dev/ (IDE build & smoke)
├── docs/                     SPEC.md (contract), DECISIONS.md, DEV.md + decisions/ (one file each)
├── brand/                    logo + identity assets (black & white)
│
├── pnpm-workspace.yaml
└── turbo.json
```

### 4.2 Generated Project Layout

```
<project>/
├── server/                       Nitro server root (serverDir)
│   └── routes/api/
│       ├── auth/                 register, login, logout, session; /api/auth/sso/** (D-120),
│       │                         /api/auth/passkey/** (D-20261206/D-20261207) and
│       │                         /api/auth/totp/** (D-20261211) are framework-owned
│       ├── files/                [id].get — token-only download proxy (D-116)
│       ├── jobs/                 index.post, [id].get/delete (D-107)
│       └── todos/                index.get/post, [id].patch/delete,
│                                 [id]/files/index.post, [id]/files/[fileId].delete (D-116)
├── src/                          React client: pages + layouts + components + lib (D-058)
│   ├── app.tsx                   providers + the one explicit route table
│   ├── main.tsx                  theme + i18n + router bootstrap
│   ├── pages/                    login, register, dashboard, recover/email, not-found
│   ├── layouts/                  app-layout, auth-layout
│   ├── components/               app-specific pieces (theme/locale/todo widgets)
│   │   └── ui/                   shadcn-style primitives, copied in and owned (D-090)
│   ├── lib/                      api, session, theme, i18n, dates, utils (cn)
│   └── styles.css                the Tailwind entry: @import + @theme + the theme blocks
├── db/
│   ├── schema.ts                 Drizzle tables + policies + auth re-export
│   └── views/                    SQL views declared with defineView (D-097), one file per view
├── locales/en.json, it.json
├── .facilis/                     dev-only state, never source: db/snapshot.tar.gz, binary/, logs/*.jsonl (D-119)
├── index.html
├── vite.config.ts                one plugin: facilis() / staticApp() (@facilis.dev/vite, D-20261213)
├── facilis.config.ts             the one config: roles, permissions, storage, nitro options
├── tsconfig.json
├── package.json                  scripts.dev = "vite dev"; @facilis.dev/* pinned exactly (D-166)
├── scripts/                      check-pm.mjs
├── docs/                         project docs, full-stack templates only (D-235):
│   ├── ARCHITECTURE.md           how the app is put together
│   ├── AUTH.md                   roles, permissions, the auth surface
│   └── DECISIONS.md              the choices this app made, and why
├── GUIDE.md                      the build guide every template ships (D-235)
├── DESIGN.md                     the project's visual contract the AI reads (D-185)
└── README.md
```

**Note:** the generated tree **is** the template's example app (D-062), not a separate
scaffold: the IDE inlines that source at build time and adds only the files the IDE owns —
`.facilis/facilis.app.json`, the generated `package.json`, the standalone `tsconfig.json`,
`.npmrc`, `README.md` and `scripts/check-pm.mjs` (D-168), plus the documentation scaffolding
(D-235): `GUIDE.md` in every template and the three `docs/` files in the two full-stack ones,
each written from one module so the copies cannot drift; `DESIGN.md` comes from the example and
all four templates ship the same token contract with its "fill this in" preamble. The layout
above is the full-stack
template (`examples/todo-app`), which also gets the liveness `ping` route, the HMR hint/style
and the in-process Nitro runner. The static template (`examples/showcase-app`) is the same
IDE-owned files over a plain Vite + React + Tailwind tree — no `server/`, `db/` or
`facilis.config.ts`, and its `package.json` carries no **server-side** `@facilis.dev/*` runtime dependency —
only the UI dependency surface and the build-time-only prerender plugin devDependency
(D-202/D-168, D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface). The documentation
template (`examples/docs-app`) is the same static shape plus a content tree: Markdown/MDX
pages under `src/content/docs/` whose frontmatter, file-derived routes, sidebar, prev/next
links and page TOCs are an example-local convention (issue #163), with the same prerender
declaration surface, and it ships no `docs/` set: a site has a content tree, not a
maintainer's manual (D-235). The empty full-stack template (`examples/starter-app`) has the same
layout and wrappers with the login-only
surface — auth routes, pages, schema and migrations, no todo/file/job route or page — and gets
the in-VM Nitro runner override. New
projects pick a template in Home's New project dialog (D-168); the run manifest comes from the
template registry, not from the files. The acceptance probe runs from the IDE page, not inside
the app. Nitro v3 in Vite mode requires the server directory to be declared via `serverDir`.
`facilis()` mounts Nitro and supplies it from `facilis.config.ts`: the framework defaults are
`serverDir: "./server"` and `experimental.openAPI: true`, and a project overrides only what it
changes in the config's optional `nitro` section. Route files live under `server/routes/`, not
`routes/` at project root.

**Build output (D-202).** `vite build` prerenders exactly the declared eligible page routes:
`/about` emits `dist/about/index.html`, `/` emits `dist/index.html`, each with real content,
per-route title/meta and — when `prerender.origin` is set — a canonical link, plus
`dist/sitemap.xml` from the same allowlist. The SPA shell is always emitted as
`dist/shell.html` and stays the fallback for every non-declared route; when `/` is not
declared, `dist/index.html` is the shell. Prerender output is build output, never a release
artifact (D-158/D-159). The static template declares its allowlist in `vite.config.ts` (a
build-time-only framework plugin, D-168/D-202) — it still has no `server/`, `db/` or
`facilis.config.ts`.

Every `@facilis.dev/*` dependency in `package.json` is an **exact version installed from npm**,
like any other dependency (D-166, D-198): each package carries its released version in
`packages/*/package.json`, the IDE build reads those manifests at build time and compiles a
per-package minimum table (`__FACILIS_MINIMUM_PACKAGES__`), and the template pins every framework
package to its own committed version. Opening a project whose pins fall below that table does
not boot silently: the IDE blocks and offers an explicit update through the upgrade engine
(D-065/D-070); `file:`/`workspace:` pins (dev-local, D-196) and projects without framework
dependencies pass. The generated tree therefore carries no `vendor/` directory and no
tarball-path shim — `scripts/` holds only `check-pm.mjs` — and npm fetches the framework packages
when the project installs. A dev build keeps the local route unchanged (D-196).

**The allowed direct dependency surface (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).**
A generated manifest declares only `@facilis.dev/*`, `react`, `react-dom` and `vite`, plus a closed
exception list in which every entry names the change that retires it: `typescript` and `vitest`
(the binaries the example's own `typecheck`/`test` scripts run — pnpm links binaries from direct
dependencies only; the examples are linted from the repo root, so no per-example `oxlint`),
`@types/react`/`@types/react-dom` (pnpm exposes no transitive `@types`), and `marked` +
`@mdx-js/mdx` in `docs-app` (the Markdown pipeline stays example-local, SPEC v1.39). The framework
packages carry their own runtime — `nitro` is a required peer of `@facilis.dev/nitro`,
`@electric-sql/pglite` a dependency of `@facilis.dev/db` — so an example declares neither. Every other
third-party library is owned by a Facilis package and reached through its entry point or a subpath
(`@facilis.dev/core/zod`, `@facilis.dev/db/pg-core`, `@facilis.dev/auth/browser`): a project never
declares a library a Facilis package already owns, because pnpm's isolated layout would give it a
second instance. The manifest is a copy of the example's, so an example declares what it imports, and
the static path's drop-list is explicit data rather than an implicit set. An example declares its
framework **build** dependencies too (`@facilis.dev/vite` in `devDependencies`, §5.13) and the
generated manifest carries them: copying only `dependencies` would silently drop the preset the
project's `vite.config.ts` imports. `@facilis.dev/frontend` owns `tailwindcss` and the
`./styles.css` entry, `@facilis.dev/vite` owns `@tailwindcss/vite`, and the IDE build reads the
Tailwind version from the framework manifests when it emits the `@tailwindcss/oxide-wasm32-wasi`
pin (D-090) — one source of truth, not the example's devDependency, and a frontend/preset drift
fails the build.
An allowlist guard enforces the surface and fails on a new unapproved dependency or a bare
third-party import in an example's sources (epic #347).

`db/migrations/` and its `meta/` journal are not part of the generated project: DDL is a release
artifact generated from the tag pair, never a directory the app carries (D-158). The dev boot
materializes the declaration in `db/schema.ts` (or its folder form `db/schema/index.ts`, #350);
nothing replays committed SQL (D-193/D-201). A tree that declares tables under `db/**` while
neither entry resolves does not boot with an empty schema: the generated module fails with an
explicit error naming both paths (D-20261213).

---

## 5. Facilis Packages

### 5.1 `@facilis.dev/core`

Public API:

```typescript
// Config
export { defineConfig } from "./config"
export type { FacilisConfig } from "./config"

// Binary storage (D-116/D-117, §5.10)
export { DEFAULT_STORAGE_CONFIG, STORAGE_DRIVERS } from "./config"
export type {
  FacilisStorageConfig,
  FacilisStorageConfigInput,
  FacilisStorageEncryptionConfig,
  StorageDriverKind,
} from "./config"
export { StorageUnavailableError, unavailableStorage } from "./storage"
export type {
  StorageApi,
  StorageDownloadOptions,
  StoragePresignOptions,
  StoragePutResult,
  StorageStream,
  StorageTokenPayload,
} from "./storage"

// Routes (the security contract)
export { defineAuthorizedHandler, createAuthorizedRoute } from "./route"
export type {
  AuthorizedHandlerConfig,
  AuthorizedHandlerContext,
  AuthContext,
  RouteRuntimeOptions,
} from "./route"
export type { RawDbAccessor, RawDbOptions, RawRouteContext } from "./route-context"

// Declared surface (D-226, §8.9)
export { defineRawRoute } from "./raw-route"
export type { RawRouteAuth, RawRouteConfig, RawRouteHandler } from "./raw-route"
export { defineServerExtension } from "./server-extension"
export type { ServerExtensionConfig, ServerExtensionKind } from "./server-extension"
export {
  assertSurfaceReason,
  isFacilisRouteHandler,
  isFacilisServerExtension,
  SURFACE_CLASSES,
  surfaceDeclaration,
} from "./surface"
export type { SurfaceClass, SurfaceDeclaration, SurfaceKind } from "./surface"
export {
  parseSecuritySurface,
  SECURITY_SURFACE_FORMAT_VERSION,
  securitySurfaceSchema,
  serializeSecuritySurface,
} from "./security-surface"
export type { SecuritySurfaceDocument, SecuritySurfaceRoute } from "./security-surface"

// Shared project types (the runtime manifest is retired)
export type {
  BlockManifest,
  ApiHint,
  RouteMeta,
  SchemaSnapshot,
  TableSnapshot,
  ColumnSnapshot,
  ForeignKeySnapshot,
  PolicySnapshot,
} from "./project-types"

// Release tooling (D-086: the engine is browser-safe so the Studio imports it;
// the schema lens is planSchema over the declared snapshots, D-158/D-159, issue #48)
export { buildReleasePreview } from "./release-preview"
export type {
  ReleasePreviewInput,
  ReleaseRouteFact,
  ReleaseSnapshot,
} from "./release-preview"
export type {
  ReleasePreview,
  SchemaDiff,
  RiskClass,
  ApiDiff,
  ApiRouteChange,
  ApiRouteRef,
  SecurityDiff,
  BreakingChange,
  ReleaseWarning,
  GitRef,
} from "./release"

// i18n
export { t } from "./i18n"

// Background jobs (D-107; the full type surface is §7.9)
export { defineJob, isJobDefinition, serializeJobData, JobError } from "./jobs"
export type {
  EnqueueJobOptions,
  JobDefinition,
  JobErrorCode,
  JobJson,
  JobListOptions,
  JobOverrides,
  JobQueueStats,
  JobRecord,
  JobRunContext,
  JobStatus,
  JobsApi,
} from "./jobs"
export { DEFAULT_JOBS_CONFIG, facilisJobsConfigSchema } from "./jobs-config"
export type { FacilisJobsConfig, FacilisJobsConfigInput } from "./jobs-config"

// Logging (D-119): entry shapes + ctx.log contract; sinks live in @facilis.dev/nitro
export {
  LOG_KINDS, LOG_LEVELS, NOOP_LOGGER, NOOP_LOGGING_API,
  createAccessEntry, createErrorEntry,
} from "./logging"
export type {
  AccessLogEntry, AppLogEntry, AuditLogEntry, ErrorLogEntry,
  FacilisAuditInput, FacilisLogger, FacilisLoggingApi, FacilisLogRequestMeta,
  LogEntry, LogEntryMeta, LogKind, LogLevel,
} from "./logging"
export { DEFAULT_LOGGING_CONFIG, facilisLoggingConfigSchema } from "./logging-config"
export type { FacilisLoggingConfig, FacilisLoggingConfigInput } from "./logging-config"

// SSO config (D-120); the protocol lives in @facilis.dev/auth
export {
  DEFAULT_SSO_CONFIG, SSO_PROVIDER_KINDS, ssoConfigSchema, ssoProviderSchema,
} from "./sso-config"
export type {
  FacilisSsoConfig, FacilisSsoConfigInput, FacilisSsoProvider, SsoProviderKind,
} from "./sso-config"
```

**Browser-safe subpaths.** The root barrel re-exports `route.ts`/`sudo.ts`, whose values come
from `@facilis.dev/db`, and `./config` imports zod, so a browser bundle must not import either
(D-232). The modules a browser needs are exposed directly: `@facilis.dev/core/i18n`, and
`@facilis.dev/core/egress-origin` (the D-229 bridge strings, import-free). `ide/src` imports
the egress strings from that subpath; `ide/src/browser-graph.test.ts` walks the IDE's import
closure and fails on any `packages/db` module, unresolved `@facilis.dev/*` specifier or `node:`
value import it reaches — the class of regression a production bundle hides by tree-shaking.

`@facilis.dev/core/zod` re-exports `z` and the types projects use from the package's own
`zod` dependency, so a schema is one instance instead of two (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface). It is
deliberately **outside** the root barrel: the root entry is server-heavy, and a client bundle must
not inherit it to get a validator.

### 5.2 `@facilis.dev/db`

Exports:

- `createDb(options)` — Drizzle client for PGlite (dev) / Postgres (prod). Dev PGlite is
  in memory; `snapshot()` serializes the cluster, `loadSnapshot` restores it, and
  `activity()` counts client operations so the dev snapshotter can skip idle ticks (D-052).
  The postgres driver (D-068) opens a `pg` pool lazily, has no cluster dump (a postgres
  `snapshot()` rejects), and is reached with the deployment's least-privileged
  `facilis_app` role, so RLS is enforced by the database rather than by a privileged client
- `policyContext` — `drizzle-policy` wrapper for tenant/role scoping
- `rlsForTable`, `tenantIsolationPolicy`, `ownerIsolationPolicy`, `rolePolicy` — RLS policy helpers declared in `db/schema.ts`; the release generator renders them into the artifact (D-158)
- `PolicyScopedDatabase` — type of the db object passed to handlers
- `facilisFiles` — file metadata table (content hash, name, mime, size, owner, tenant) with
  a restrictive `tenant_isolation` policy plus the permissive `facilis_files_tenant_access`
  gate the scoped role needs to insert the metadata row (a restrictive policy alone denies
  everything, D-008); the runtime that writes it is §5.10/D-116
- `fileLinks(parent, { table, column })` — generates the per-entity link table that attaches
  `facilisFiles` rows to a parent row (FK cascades + a `parent_access` policy that inherits
  the parent's RLS through EXISTS, D-053)
- `defineView({ name, columns, query, tables?, permission? })` — declares a full read-only
  SQL view in `db/views/*.ts` and returns a Drizzle view for `db.select().from(...)`. Without
  `permission` the framework creates it with `security_invoker = true`, so a route runs it as
  the policy-scoped `facilis_app` role and the base tables' RLS is the view's permission
  (D-097). With `permission` it is a **definer** view (`security_invoker = false`) gated by a
  `nullif(current_setting('app.permissions', true), '')::jsonb ? '<permission>'` predicate: that
  permission alone decides access and the base tables are not consulted; the permission must
  be declared in `facilis.config.ts` (D-098)
- `applyViews(db, modules, { permissions })`, `viewDefinitionStatement(name, sql, permission?)`,
  `runReadOnlyQuery(db, sql, limit)` — the boot/dev tooling behind `POST /__facilis/dev/query|view`;
  an undeclared view permission is a `view_failed` warning, never a silent grant (§11.2, D-098)
- `facilisJobs` — the persistent job-queue table (name, status, JSONB input/output, attempts,
  maxAttempts, timeoutMs, runAt/startedAt/finishedAt, tenant): tenant-scoped with the framework RLS
  policy, re-exported by the project's `db/schema.ts` so the generated release artifact owns its DDL
  (D-107, D-158).
  Access is permission-gated at the database level (D-145): `SELECT` requires `jobs:read`,
  `INSERT`/`UPDATE`/`DELETE` require `jobs:exec`; the engine's own scope passes both as framework
  permissions, a request scope carries the session's (or Bearer client's). Only a job *body* runs as
  the `jobs` service account (see the audited-sudo bullet). Cross-user visibility within the tenant
  is the endpoint's responsibility — the queue has no owner column.
- `ensureAppRole(db)` — provisions the non-superuser `facilis_app` role and reconciles its
  privileges with the live schema (§8.4.6, D-136): a table with RLS gets DML for the app role, a
  table without RLS gets none and is system-only. Returns the system-only table names.
- `resolveServiceAccount(db, email)`, `runWithServiceAccount(db, { account, sudoId, tables }, fn)`,
  `runAsServiceAccount(db, opts, fn)`, `writeSudoAudit` — the audited elevation and its append-only
  trail behind `ctx.sudo` (§7.4/§8.4.5, D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role):
  no second Postgres role and no `SET ROLE`; the block runs in a SAVEPOINT of the same transaction
  with the identity GUCs (`app.user_id`, `app.roles`, `app.sudo_id`) pointing at the impersonated
  service account, and they are restored in a `finally`. `runAsServiceAccount` is the job/CLI
  counterpart with its own transaction: it takes the job's required `dbTables` (possibly `[]`,
  D-162) and the `rawSql` flag, guards the elevated client with that declaration and audits the
  observed relations; `ctx.sudo` still requires a non-empty subset of the route's `dbTables`

**Subpath `@facilis.dev/db/pg-core`.** The table-builder and operator surface the schema DSL uses
— `pgTable`, `pgEnum`, the column types, `sql`, `relations`, the index helpers and the
`drizzle-orm` operators — re-exported from the package's own `drizzle-orm` dependency, so
`db/schema.ts` imports one specifier instead of the library (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface). The
analyzer classifies the subpath as `pg-core` in the same change that adds it
(`packages/analyze/src/passes/schema-dsl.ts`): a table builder it cannot classify stops producing
D-157 facts, so the mapping and its fixture are part of the subpath's contract.

### 5.3 `@facilis.dev/auth`

Exports:

- `sessionMiddleware` — Nitro middleware populating `event.context.auth`; it resolves the
  cookie or `Authorization: Bearer` hash through the definer surface (below) and attaches the
  resolved user, roles, expanded permissions, `sessionHash` (SHA-256 hex of the credential) and
  `via`; a cookie session for a service account, or one whose resolved tenant is not the
  deployment's, stays anonymous (D-040, D-142,
  D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation)
- `ensureIdentityFunctions(db)`, `resolveSessionIdentity(db, hash)`, `resolveTokenIdentity(db,
  hash)`, `resolveServiceAccountIdentity(db, email)` — the **definer surface**
  (D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation). The SQL functions
  `public.facilis_session_identity(p_hash)`, `public.facilis_token_identity(p_hash)` and the
  boot-only `public.facilis_service_account_identity(p_email)` are `SECURITY DEFINER`, `STABLE`,
  `set search_path = pg_catalog, pg_temp`, fully qualified and return exactly the identity row
  the hash names; `PUBLIC` is revoked and `facilis_app` is the only grantee. Provisioning runs
  after the schema reconcile and `ensureAppRole` (dev boot does it, the operator does it in
  production, POSTGRES §4)
- `createSession()`, `destroySession()`, `validateSession()` — the `sessions` row key is
  `sha256(cookie id)`; the raw id exists only in the cookie, so a tenant-wide read of the table
  cannot be replayed as a session (D-144). `createSession` inserts a row for a user, so it runs
  inside an audited elevation before a session exists; `validateSession` is the authenticated
  helper and needs an identity in its scope
- API clients (D-142): `createApiClient(db, input, config)`, `listApiClients()`, `revokeApiClient()`, `issueApiToken()`, `validateApiToken()` — a client is a service user (`users.isService`) plus a hashed secret and a fixed role, validated against the declared roles because `roles` itself is system-only, so provisioning a client is deployment-time work (an elevation cannot read the table); the framework-owned `POST /api/auth/token` exchanges the client id + secret for a short-lived Bearer token (no refresh token), rate-limited per client id (D-143, `auth.apiClients.rateLimit` → `429 too_many_requests` with `retry-after`), and the session middleware resolves `Authorization: Bearer` before the cookie
- `hasPermission(user, permission)` — RBAC check helper
- `expandRoles(roles, roleMap)` — expands roles to permission set (pure function, reads config)
- `db` — re-export of the auth tables (`users`, `sessions`, `roles`, `role_permissions`, `user_roles`, `api_clients`, `api_tokens`)
- `seedFromConfig(config)` — renders the `roles`/`role_permissions` seed statements from `FacilisConfig.auth`; they ship in the release artifact, and applying them is the operator's job (D-158/D-204)
- `resolveServiceAccount(db, email)`, `SERVICE_ACCOUNTS` — the framework's own identities: an
  `is_service` user seeded by the release artifact with ordinary `user_roles` (§8.4.2), resolved
  by email through the definer surface (so boot works on a `facilis_app` connection), with the
  boot check that refuses a missing, non-service or roleless account
  (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role,
  D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation)
- `registerInitialAdmin()` — grants `admin` once, when the registration's canonical email matches `FACILIS_INITIAL_ADMIN` AND the caller presents the operator's `FACILIS_INITIAL_ADMIN_TOKEN` (D-150); the email alone is not a credential
- `normalizeEmail(email)` — canonical email form (trim + lowercase) used by every auth lookup, insert and comparison; `users` carries a unique `lower(email)` index (D-150)
- Email verification (D-156): `issueEmailVerification()`, `consumeEmailVerification()` and `markEmailVerified()` own the single-use token (`sha256(token)` in `auth_email_verifications`, TTL from `auth.verification.tokenTtlMs`) and the `users.email_verified_at` transition; delivery is the project's, never the framework's
- Login/logout/register route blueprints (optional to install)
- Role-assignment API blueprint (`POST /api/users/:id/roles`)
- Single sign-on (D-120): `ssoProviderList()` (the public provider list), the start/callback orchestration for OIDC/OAuth2/SAML, the `auth_identities` and `auth_sso_states` tables, and the framework-owned routes `GET /api/auth/sso/providers`, `GET /api/auth/sso/:provider/start` and `GET|POST /api/auth/sso/:provider/callback` (implemented by `@facilis.dev/nitro`)
- TOTP second factor (D-20261211-totp-is-the-second-factor-for-password-logins): the RFC 6238 primitives (base32 secret, HOTP/TOTP code, ±1-step verification, `otpauth://` URI, recovery-code generation and SHA-256 hashing), `startTotpEnrollment()`, `confirmTotpEnrollment()`, `disableTotp()`, `totpStatus()`, `totpLoginGate(config, hasConfirmed)`, `beginTotpChallenge()`, `verifyTotpLogin()`, `recoverWithRecoveryCode()`, the `auth_totp_credentials`, `auth_totp_recovery_codes` and `auth_totp_challenges` tables, and the framework-owned `/api/auth/totp/**` namespace (implemented by `@facilis.dev/nitro`). Only a password login is challenged: a passkey session never is, and an SSO login delegates MFA to the IdP. Disabling requires the current password and is refused for a passkey-only account (`totp_passkey_only`).
- Passkeys (D-20261206, D-20261207): `resolvePasskeyRelyingParty()`, `createPasskeyRegistrationOptions()`, `verifyPasskeyRegistration()`, `createPasskeyAuthenticationOptions()`, `verifyPasskeyAuthentication()`, `listPasskeys()`, `renamePasskey()`, `removePasskey()`, `enablePasskeyOnly()`, `disablePasskeyOnly()`, `startPasskeyRecovery()`, `completePasskeyRecovery()`, `countPasskeyCredentials()`, `issueRecoveryEmailToken()`, `startEmailPasskeyRecovery()`, `passwordLoginAllowed(user, policy)`, the `auth_passkeys`, `auth_passkey_challenges`, `auth_passkey_recovery_codes` and `auth_passkey_recovery_tokens` tables, and the framework-owned `/api/auth/passkey/**` namespace (implemented by `@facilis.dev/nitro`). WebAuthn verification uses `@simplewebauthn/server`; attestation is `none`. The SSO callback refuses a passkey-only account with `sso_passkey_required`, and under `enforcement` it refuses every account with a credential ("enrolled") or every account ("all"). Email recovery is opt-in, single-use and delivered through the D-156 webhook.

**Subpath `@facilis.dev/auth/browser`.** The browser half of WebAuthn — the registration and
authentication helpers and their response types — re-exported from the package's own
`@simplewebauthn/browser` dependency, with no server import and no `node:` value import reachable
from it (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface). The server half stays in the root entry, so a
client module never pulls `@simplewebauthn/server`, the db or the session middleware into its bundle.

**Auth tables (from `@facilis.dev/auth/db`):**

```typescript
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(), // stored canonical (lowercase); unique index on lower(email) (D-150)
  tenantId: tenantColumn(), // @facilis.dev/db: uuid NOT NULL DEFAULT app.tenant_id (D-040)
  passwordHash: text("password_hash"),
  passkeyOnly: boolean("passkey_only").notNull().default(false), // D-20261206
  isService: boolean("is_service").default(false).notNull(), // D-142: API service account, never loggable
  emailVerifiedAt: timestamp("email_verified_at"), // null = pending; set by the link or an SSO claim (D-156)
  createdAt: timestamp("created_at").defaultNow(),
}, () => [uniqueIndex("users_email_lower_idx").on(sql`lower(${table.email})`)])

// App-scoped (D-136): no tenant column of its own, so the policy inherits the parent user's
// visibility — exists (select 1 from users u where u.id = user_id), the D-053 pattern.
// RLS being on is what grants facilis_app access to the table at all.
export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").references(() => users.id).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
}, () => [parentUserAccessPolicy("sessions_user_access")]).enableRLS()

// API clients (D-142): app-scoped through the parent service user, like sessions. The secret and
// the tokens are SHA-256 hashes; plaintext exists only in the creation/issue result.
export const apiClients = pgTable("api_clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: text("client_id").notNull().unique(),
  secretHash: text("secret_hash").notNull(),
  name: text("name").notNull(),
  role: text("role").notNull(),                 // validated against config.auth.roles
  userId: uuid("user_id").notNull().references(() => users.id), // the service user
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at").defaultNow(),
  revokedAt: timestamp("revoked_at"),
  lastUsedAt: timestamp("last_used_at"),
}, () => [parentUserAccessPolicy("api_clients_user_access")]).enableRLS()

export const apiTokens = pgTable("api_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  tokenHash: text("token_hash").notNull().unique(),
  clientId: uuid("client_id").notNull().references(() => apiClients.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  revokedAt: timestamp("revoked_at"),
  lastUsedAt: timestamp("last_used_at"),
}, () => [parentUserAccessPolicy("api_tokens_user_access")]).enableRLS()

// System-only (D-136): no RLS, no privilege for facilis_app. Seeded by the release artifact and
// never read at runtime — permissions reach the app from facilis.config.ts via expandRoles().
export const roles = pgTable("roles", {
  name: text("name").primaryKey(),
})

export const rolePermissions = pgTable("role_permissions", {
  role: text("role").references(() => roles.name),
  permission: text("permission"),
})

export const userRoles = pgTable("user_roles", {
  userId: uuid("user_id").references(() => users.id),
  role: text("role").references(() => roles.name),
  assignedBy: uuid("assigned_by"),
  assignedAt: timestamp("assigned_at").defaultNow(),
}, () => [parentUserAccessPolicy("user_roles_user_access")]).enableRLS()

// Single sign-on (D-120). Written only inside the audited ctx.sudo elevation (actor system:sso).
export const authIdentities = pgTable("auth_identities", {
  provider: text("provider").notNull(),       // auth.sso provider id
  subject: text("subject").notNull(),         // IdP subject / NameID
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  email: text("email"),
  tenantId: tenantColumn(),
  createdAt: timestamp("created_at").defaultNow(),
  lastLoginAt: timestamp("last_login_at"),
}, (t) => [primaryKey({ columns: [t.provider, t.subject] }), ...rlsForTable({ tenantColumn: "tenant_id" }).policies])

export const authSsoStates = pgTable("auth_sso_states", {
  state: text("state").primaryKey(),          // 32 random bytes, base64url, single use
  provider: text("provider").notNull(),
  codeVerifier: text("code_verifier"),        // PKCE S256 verifier
  nonce: text("nonce"),
  requestId: text("request_id"),              // SAML AuthnRequest id (InResponseTo)
  redirectTo: text("redirect_to"),            // same-origin path only
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  tenantId: tenantColumn(),
}, () => [...rlsForTable({ tenantColumn: "tenant_id" }).policies])

// Email verification links (D-156): one active token per user, sha256(token) as the key; written
// and consumed inside the audited ctx.sudo elevation (actor system:auth) because no session exists.
export const authEmailVerifications = pgTable("auth_email_verifications", {
  id: text("id").primaryKey(),                // sha256(token)
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
  tenantId: tenantColumn(),
}, () => [...rlsForTable({ tenantColumn: "tenant_id" }).policies])

// Passkeys (D-20261206): one row per credential; the challenge row is single use (5-min TTL)
// and the recovery code row stores sha256(code). All three are RLS-scoped like the SSO tables.
export const authPasskeys = pgTable("auth_passkeys", { /* id, user_id, credential_id, public_key, counter, transports, aaguid, label, created_at, last_used_at, tenant_id */ })
export const authPasskeyChallenges = pgTable("auth_passkey_challenges", { /* id, user_id, purpose, challenge, created_at, expires_at, tenant_id */ })
export const authPasskeyRecoveryCodes = pgTable("auth_passkey_recovery_codes", { /* id, user_id, created_at, used_at, tenant_id */ })
export const authPasskeyRecoveryTokens = pgTable("auth_passkey_recovery_tokens", { /* id (sha256 of the link token), user_id, created_at, expires_at, used_at, tenant_id */ })

// TOTP second factor (D-20261211). One credential row per account (the secret is base32 and
// unusable until confirmed_at; last_used_step claims the step of the last accepted code, so a
// code cannot be replayed on a fresh challenge), ten single-use recovery-code hashes, and a
// single-use challenge row keyed by sha256(random) with the random only in an HttpOnly cookie.
// All three are RLS-scoped like auth_passkeys.
export const authTotpCredentials = pgTable("auth_totp_credentials", { /* user_id (PK, FK users), secret, confirmed_at, last_used_step, created_at, tenant_id */ })
export const authTotpRecoveryCodes = pgTable("auth_totp_recovery_codes", { /* id, user_id, code_hash, used_at, created_at, tenant_id */ })
export const authTotpChallenges = pgTable("auth_totp_challenges", { /* id (sha256 of the cookie random), user_id, expires_at (5-min TTL), consumed_at, created_at, tenant_id */ })
```

**Critical:** the `role_permissions` table is a **projection** of `facilis.config.ts`. It is seeded by the release artifact's seed statements and never written at runtime (D-158); applying the artifact is the operator's job (D-204).

**Single sign-on (D-120).** A provider is declared in `auth.sso.providers` (OIDC, generic OAuth2 or SAML); the config names the ENV VAR that holds its secret, never the secret. The flow is authorization-code based: a single-use state row (plus PKCE verifier, OIDC nonce or SAML request id) is written before the redirect, the callback consumes it once, identity resolution and user/role/identity writes run inside the audited `ctx.sudo` elevation (actor `system:sso`), and the session is created with `createSession` + the framework cookie helper. An unverified email never links to or provisions a user; `autoProvision` (default true) creates one with a null password hash and the provider's role. The public provider list hides a provider whose secret/certificate env var is missing. Email verification (D-156) decides the linking rule: a VERIFIED password account links (the mailbox is proven), while a pending one is claimed by the identity — its placeholder password is removed and the account marked verified — so an attacker who merely registered the address first cannot keep it. See `docs/SSO.md`.

### 5.4 `@facilis.dev/blocks` — removed (D-131)

The headless-blocks package never shipped and is retired: the template v2 frontend copies Base
UI primitives into the project (`src/components/ui`, D-090/D-096) and the AI writes pages against
that owned source, so a versioned block supply chain has no consumer. The skeleton package is
deleted (§12 keeps the Phase 5 number as a tombstone). The `BlockManifest` type stays as a
reserved slot (§7.2) and the validator's block list is always empty (D-131); the runtime
manifest endpoint that once carried it is retired.

### 5.5 `@facilis.dev/ai`

Exports:

- `buildPrompt(manifest, mode)` — system prompt (A or B variant)
- `assembleContext(vivari, manifest, openFiles, diff, mode)` — preload builder
- `parseResponse(raw)` — AIResponse parser
- `buildProjectContext(input)` — projects an `Analysis` (+ optional pre-patch one) into the
  typed validator context; the caller supplies the facts (the IDE from the analyzer worker)
- `validatePatch(patches, { context, requiresConfirmation, allowedRootFiles, writePolicy, confirmedSurface, confirmedClientSurface })` —
  25-rule validator over analyzer facts (D-092); `writePolicy` selects rule 11's write scope
  (`"open" | "managed"`, default `"managed"`, D-167); a declared capability returns
  `surfaceRequests` until the caller revalidates with `confirmedSurface: true` (D-226) for server
  declarations or `confirmedClientSurface: true` (D-20261206) for client declarations; the main
  entry stays browser-safe and the only parser is the injected syntax checker
- `applyPatch(controller, patch)` — writes through `kernel.writeFiles`

### 5.6 `@facilis.dev/nitro` — Vite plugin + Nitro module

This package has **four entry points**: the Vite plugin (which also mounts Nitro), the Nitro module it carries, the route-facing session-cookie helpers, and the route-facing binary-storage helpers (D-116).

**Entry 1 — `@facilis.dev/nitro/vite` (Vite plugin + Nitro mount):**

```typescript
// packages/nitro/src/vite.ts
import { resolve } from "node:path"
import type { Plugin } from "vite"
import type { NitroModule } from "nitro/types"
import { nitro } from "nitro/vite"

import { loadNitroOptions } from "./config"
import { facilisNitroModule } from "./module"

export interface FacilisVitePlugin extends Plugin {
  readonly nitro: NitroModule
}

export type FacilisPlugins = [FacilisVitePlugin, ...Plugin[]]

export function facilis(): FacilisPlugins {
  const plugin: FacilisVitePlugin = {
    name: "facilis",
    enforce: "pre",
    nitro: facilisNitroModule,
    async config(userConfig) {
      // Nitro's Vite plugin reads this key; `enforce: "pre"` makes this hook run first.
      const root = userConfig.root === undefined ? process.cwd() : resolve(userConfig.root)
      return { nitro: await loadNitroOptions(root) }
    },
  }
  return [plugin, ...nitro()]
}
```

The plugin also owns the route-metadata virtual module: it analyzes the project with
`@facilis.dev/analyze` (parser injected from `rolldown/utils`), maps the route facts to the
OpenAPI contract and invalidates on any project source edit. `facilis()` takes no
options; the analyzer owns the DSL layout (`server/routes/**`, `server/api/**`).

**Declared-surface gate and export (D-226).** At `buildStart` the plugin runs
`securitySurfaceIssues()` over the same analysis: a production build fails on an
`undeclared`/`unknown` route, an undeclared server extension, a forbidden `@facilis.dev/db`
import or an undeclared `eval`/`new Function`/computed `import()`; dev reports the same issues as
warnings and keeps the 404 fallback. The Nitro module writes `security-surface.json` to the
server output on `compiled`, and the dev-only route `/__facilis/security-surface.json` serves the
same bytes (same builder, same serializer) for the IDE download.

**Prerender build pass and dev serving (D-202).** `facilis()` also owns the opt-in prerender
step: a `closeBundle` pass renders the declared eligible routes in-process (the #80 spike's
Arm C — no worker, no headless browser), fetching public data over loopback HTTP with no
session or system identity, and writes per-route HTML + the XSS-escaped `prerender-data`
state island + `sitemap.xml` + the `shell.html` fallback (§4.2). A declared-but-ineligible
route or a 401/403/error data response fails the build with a framework code — an error body
is never written as a page. In dev, a `configureServer` middleware serves the stored HTML for
`GET` + `Accept: text/html` on declared routes (rewriting root-relative hrefs to the preview
base) and the shell otherwise; the Service Worker is unchanged (D-132). Eligibility comes from
the analyzer's `prerender-eligible` page fact (§5.11), never from execution.

**Entry 2 — `@facilis.dev/nitro` (Nitro module):**

```typescript
// packages/nitro/src/module.ts
import type { NitroModule } from "nitro/types"

export const facilisNitroModule: NitroModule = {
  setup(nitro) {
    // 1. Expose the generated OpenAPI spec as a virtual import
    nitro.options.virtual ||= {}
    nitro.options.virtual["#facilis/openapi"] = () =>
      `export default ${JSON.stringify(nitro.options.openAPI?.spec ?? {})}`

    // 2. Expose the resolved facilis.config.ts
    nitro.options.virtual["#facilis/config"] = () =>
      `import cfg from "${nitro.options.rootDir}/facilis.config.ts"; export default cfg`

    // 3. Register the meta routes
    nitro.options.handlers.push(
      { route: "/__facilis/health", handler: "./runtime/routes/__facilis/health.get" },
    )
  },
  name: "facilis",
}
```

> **Nitro v3 note (verified 2026-12-18 against `nitro@3.0.261211-rc`):** there is no
> `nitro/kit` entry point and no `defineNitroModule` helper — a Nitro module is a plain
> object `{ name, setup(nitro) }` typed via `NitroModule` from `nitro/types` (D-010).
> `nitro()` from `nitro/vite` returns `Plugin[]`; a Vite plugin may carry the module on its
> `nitro` key and pass Nitro options through the `nitro` user-config key, which is how
> `facilis()` works. Virtual-module factories in `nitro.options.virtual` return module source
> strings, evaluated on load.

**Framework middleware, logging and SSO routes.** The module registers the `context` (db) and `session` (auth) middleware on `/**`, in that order. Its runtime also owns the logging pipeline (D-119): the `runtime/logging/` module resolves the sink from the environment, appends JSON Lines to `<project>/.facilis/logs/` or stdout, and is attached to every request by the context middleware, which also resolves/returns `x-request-id`. Access/error entries are produced by `defineAuthorizedHandler` in `@facilis.dev/core`; the sudo trail is bridged in from `@facilis.dev/db`. No route exposes the log files. Before routing sync the
module applies the declared-surface allowlist to project `handlers`, `scannedHandlers`, `plugins`,
`modules` and `tasks`: an undeclared project file is removed, so it cannot be mounted or executed
at boot (D-226); the same filter is reapplied when Nitro rescans in dev.

When `auth.sso.providers` is non-empty, the module also registers one handler for `/api/auth/sso/**` (D-120) in dev and production alike. When `auth.passkeys.enabled` is true, it registers one handler for `/api/auth/passkey/**` (D-20261206/D-20261207): registration and login options/verification, credential management, passkey-only activation, recovery codes and (when `emailRecovery` is on) the emailed recovery link, plus the public `GET /config` policy slice. The handlers are normal `defineAuthorizedHandler` routes with `permission: []`; the passkey handler answers `404` when the feature is disabled. When `auth.totp.enabled` is true it registers one handler for `/api/auth/totp/**` (D-20261211): enrollment (`/enroll/start`, `/enroll/confirm`), `/status`, `/disable`, and the two anonymous challenge steps `/verify` and `/recover` (5 requests/minute per path, 5-minute challenge cookie scoped to the namespace). That handler also answers `404` when the feature is disabled. The handler is a normal `defineAuthorizedHandler` with `permission: []`: it lists the public providers, starts a login (302 to the IdP) and completes the callback (302 back to `redirectTo`). SAML's ACS POST body is parsed and Zod-validated inside the handler, and `@node-saml/node-saml` is imported lazily so projects without SAML never load it.

**Registration in the starter's `vite.config.ts`:**

```typescript
import { facilis } from "@facilis.dev/vite"

// The preset composes the Tailwind layer, facilis() (which mounts Nitro) and React, and
// supplies the framework defaults (cacheDir, the "~" alias, port 3000, the dev vhosts).
export default facilis()
```

**Nitro options in `facilis.config.ts`:**

```typescript
import { defineConfig } from "@facilis.dev/core"

export default defineConfig({
  // ...release, db, i18n, blocks, auth
  nitro: {
    // pass-through Nitro options; only what differs from the framework defaults
    devServer: { runner: "self" }, // the in-VM template's constraint (D-034)
  },
})
```

`facilis.config.ts` is the only Nitro config a project has. The framework defaults it overlays are `serverDir: "./server"` and `experimental.openAPI: true`; a project that still keeps a `nitro.config.ts` keeps working (Nitro's c12 loader reads it) but `facilis.config.ts` wins, and new projects never create one.

**Entry 3 — `@facilis.dev/nitro/session` (session-cookie helpers for routes):**

```typescript
// packages/nitro/src/session-cookie.ts
import { SESSION_COOKIE_NAME } from "@facilis.dev/auth"
import type { FacilisRequestEvent } from "@facilis.dev/core"
import { deleteCookie, getCookie, setCookie, type H3Event } from "nitro/h3"

export interface SessionCookieOptions { ttlMs: number; secure?: boolean }
export function setSessionCookie(event: FacilisRequestEvent, sessionId: string, options: SessionCookieOptions): void
export function clearSessionCookie(event: FacilisRequestEvent): void
export function sessionIdFromRequest(event: FacilisRequestEvent): string | null
```

Routes never serialise a `Set-Cookie` header themselves: the cookie name and its attributes
(`HttpOnly`, `Path=/`, `SameSite=Lax`, `Secure` in production) are the framework contract
(contracts §4.4), and h3's `setCookie`/`deleteCookie` are what write them onto the event's
response headers — the surface this server merges into the response (a `Set-Cookie` on a
returned `Response` is dropped in the in-VM Nitro dev path, D-038). h3 also appends rather
than replaces, so a cookie another handler staged on the same response survives.

**Entry 4 — `@facilis.dev/nitro/storage` (upload/download helpers for routes, D-116):**

```typescript
export interface StoredFile { id: string; name: string; mime: string; size: number; url: string }

export function storeUpload(input: {
  event: FacilisHandlerEvent
  db: PolicyScopedDatabase
  storage: StorageApi
  auth: AuthContext | null
  file: File
}): Promise<StoredFile | Response>

export function sendStoredFile(input: {
  db: PolicyScopedDatabase
  storage: StorageApi
  fileId: string
  token: string
  tenantId?: string
  responseName?: string
}): Promise<Response>
```

`storeUpload` enforces `storage.maxUploadBytes` from the file's size and streams the bytes
through the driver — after the platform has parsed the multipart body once (`request.formData()`
materializes the form, bounded by `maxUploadBytes`); no storage/crypto layer buffers it whole.
It inserts the `facilis_files` metadata row (owner from `auth`, tenant from the deployment) and
returns the stored file with a signed `/api/files/:id?token=…` URL. It does **not** attach the
file to a parent entity: the project route inserts the generated `fileLinks` row through
`ctx.db` (§5.10). `sendStoredFile` verifies the token and loads the metadata, then returns the
plaintext as a streamed response body with `content-length` from the stored plaintext size — or
redirects to a driver-presigned S3 GET (an encrypted deployment always streams and decrypts — it
has no presigned redirect); the response carries `x-content-type-options: nosniff` and an
attachment `content-disposition`. Both return a `Response` on rejection (e.g.
`file_too_large` 413, `storage_unavailable` 503).

**Why separate entry points?** Vite plugins can extend Nitro programmatically by exposing a `nitro` key (a Nitro module) on the plugin object, and Nitro's own plugin mounts by returning `Plugin[]`. `facilis()` is both: it returns the Facilis plugin carrying the module, followed by `nitro()`'s plugins. The user writes one plugin in `vite.config.ts` and gets Nitro plus all `__facilis` routes, virtual modules, and collectors. The session and storage helpers are their own entry points because they are server-runtime code: the session helpers import h3 while core's route contract does not (contracts §4.1), so the single `FacilisRequestEvent` → `H3Event` narrowing lives there and a handler stays free of h3 imports; the storage helpers are where `@facilis.dev/nitro` implements core's `StorageApi` over the Node-only `@facilis.dev/storage` package, which core itself must not depend on.

**Background jobs (D-107).** A project's server code can start an independent unit of work and
schedule it for a future instant, then read, inspect or cancel it. The design reference is
[`JOBS.md`](./JOBS.md); the public types are §7.9.

- **Definitions** are one default export per `server/jobs/**/*.ts` (`defineJob`), nested
  directories allowed, `*.test.ts` ignored. The Nitro module registers the `#facilis/jobs`
  virtual module (the same mechanism as `#facilis/config`), which renders the scanned modules as
  `JobModule[]`; an invalid or duplicate definition becomes a `job_definition_invalid` boot
  warning and is skipped, never a boot failure.
- **Engine.** `src/runtime/jobs/engine.ts` starts at most `jobs.maxConcurrent` attempts, claims
  due `queued` rows in `runAt` order, retries a failed attempt with exponential backoff while
  `attempts < maxAttempts` (delay `min(retryMaxDelayMs, retryDelayMs * 2 ** (attempts - 1))`,
  equal-jittered and at least 1 ms), aborts an attempt at its `timeoutMs`, and cancels a queued
  or running job through the attempt's `AbortSignal`. Enqueue wakes the tick; a timer still
  re-polls.
- **Persistence and recovery.** With `jobs.persist` and a migrated `facilis_jobs` table the queue
  survives a Nitro worker reload or process restart; `start()` recovers rows left `running` —
  re-queued at `now` when attempts remain, else `failed` with an `interrupted` error (at-least-once
  semantics). A project without the table degrades to the in-memory store with a
  `jobs_table_missing` warning; a runtime that fails to start is a `jobs_boot_failed` warning, and
  a scheduler/store failure during a tick is a `jobs_runtime_error` warning. Boot never fails
  because of jobs, and a handler whose `ctx.jobs` is the unavailable fallback rejects every call
  with `JobError("job_unavailable")` instead of failing the route.
- **Elevated context and table declaration.** Every attempt runs through `runAsServiceAccount`
  (actor `system:job:<name>`, operation `jobs:<name>`) in its own transaction, impersonating the
  `jobs` service account (`app.user_id`/`app.roles`,
  D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role). The definition's
  required `dbTables` (tables and views; `[]` = none) is an applied declaration (D-162): the
  elevated client is guarded by it, so an undeclared relation fails closed with
  `table_not_declared` and `db.execute` without `rawSql: true` with `raw_sql_not_allowed`. The
  violation is terminal — the attempt is not retried and the job error stores the stable code.
  The job body receives that guarded elevated client, never the request-scoped one.
- **Audit and static checks.** The sudo trail records the declared `dbTables` on
  `started/succeeded/failed` and the relations actually observed on `succeeded`
  (`observedTables`); a failure entry carries the canonical code, never the relation name.
  `@facilis.dev/analyze` reads every definition into `jobs`/`jobRelations` facts and reports the job
  diagnostics (§8.4.6); `jobs-gate.test.ts` fails a project whose jobs break the declaration
  (D-154 pattern) and AI validator rule 19 covers patches (§9.3). Jobs are not project-graph
  nodes yet.
- **`ctx.jobs` only.** `defineAuthorizedHandler` carries `JobsApi`: enqueue/schedule returns
  `{ id }`, then `get`/`list`/`queue`/`running`/`cancel`/`stats`. There is deliberately **no HTTP
  endpoint** behind it — a project that needs a user-facing surface writes a normal
  `defineAuthorizedHandler` route with its own permission and Zod body (the example does). The
  API is also on `event.context.facilis.jobs` for framework middleware.
- **Config** is the ten-key `jobs` section of `facilis.config.ts` (§7.1). Jobs are independent:
  the job context does not expose `jobs.enqueue`, so no chain is expressible — a workflow is a
  separate construct (O-017).
- **Runtime boundary.** The scheduler assumes one long-lived server process per database. A
  serverless deployment that freezes the process cannot promise a scheduled instant (O-017); a
  hard reload is what the at-least-once recovery covers.

**Workflows and manual tasks (D-135).** A workflow is a named, ordered chain of job and
approval steps, advanced by the same server process that runs the jobs. The design reference is
[`WORKFLOWS.md`](./WORKFLOWS.md); the public types are §7.10.

- **Definitions** are one default export per `server/workflows/**/*.ts` (`defineWorkflow`), nested
  directories allowed, `*.test.ts` ignored. The Nitro module registers the `#facilis/workflows`
  virtual module, rendered as `WorkflowModule[]`; an invalid or duplicate definition becomes a
  `workflow_definition_invalid` boot warning and is skipped, never a boot failure.
- **Runtime tick.** With `workflows.persist` and both migrated tables the runner expires due tasks,
  resumes waiting runs whose task settled, advances running runs whose step job settled, and
  dispatches the current step. Every transition is a compare-and-set short transaction, and the
  step job (or the approval task) and the workflow row change in the same transaction, so a
  hand-off is either fully there or not there. Boot recovers interrupted runs by re-dispatching a
  missing step job up to `jobs.maxAttempts`.
- **Manual steps.** An approval step inserts a `facilis_tasks` row and leaves the workflow
  `waiting`; nothing blocks in memory or in a transaction. The decision is the app-owned
  authorized write `ctx.tasks.decide` (the example guards it with `tasks:decide`); a rejection
  fails the run, or continues at the step named by `onReject` (a forward jump). Expiry is part of
  the tick; cancellation stops the in-flight job/task before settling the row.
- **`ctx.workflows`/`ctx.tasks` only.** There is deliberately **no HTTP endpoint** behind them — a
  project writes its own inbox/decide/start routes, with its own permissions and Zod bodies. Both
  APIs are also on `event.context.facilis.workflows`/`.tasks` for framework middleware; a runtime
  that did not boot leaves the unavailable fallback (`workflow_unavailable`/`task_unavailable`).
- **Config** is the three-key `workflows` section of `facilis.config.ts` (§7.1). v1 is linear: no
  branches/loops/fan-out/compensation, at-least-once step jobs, exactly-once decisions by CAS, no
  in-memory mode. An external signal is an app-owned webhook route deciding the pending task; a
  first-class signal step is out of scope.

### 5.7 `@facilis.dev/ui` — removed (D-096)

The v1 plain-CSS kit and its example apps are gone. Template v2 ships Tailwind CSS v4 + Base UI
with the shadcn-style components copied into the project (`src/components/ui`, §5.1). The stack's
dependencies come from `@facilis.dev/frontend` — a dependency and stylesheet surface, not a
component kit and not a resurrection of this package (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface):
the components stay copied into the project (D-090), and the template guard keeps asserting that no
component kit ships.

### 5.8 `@facilis.dev/time`

Zero-dependency date/time logic (D-056), built on `Intl` only:

- `formatDate`, `formatDateTime`, `formatTime` — localized formatting with explicit
  `{ locale, timeZone }` (runtime defaults only when omitted).
- `formatDateOnly`, `isValidDateOnly` — a calendar day is a `YYYY-MM-DD` string and never
  shifts across zones; the day domain is `0001-01-01 … 9999-12-31`.
- `dateOnlyOf`, `today` — the calendar day an instant falls on in a zone.
- `startOfDay`, `endOfDay` — the UTC `Date` of local 00:00 / 23:59:59.999, DST-aware
  (skipped and repeated midnights included).
- Types `DateInput`, `FormatOptions`, `DateOnlyFormatOptions`.

Invalid input throws (`TypeError` for wrong types, `RangeError` for bad dates/zones/instants);
ISO date-times without an explicit offset are rejected rather than read in the runtime zone.
There is nothing to configure.

### 5.9 `@facilis.dev/i18n-db`

Opt-in database i18n (D-057), in two independent pieces:

- **Translated content fields** — `Translations = Readonly<Record<string, string>>`,
  `translatedText(name)` (Drizzle `jsonb` column), `translationsSchema` (Zod),
  `resolveTranslation(value, locale, fallbackLocale?)`, `normalizeLocale`, `matchLocale`,
  `parseAcceptLanguage` and `resolveUserLocale`. The project stores the per-language texts on
  the row, resolves the user's language (saved preference → `Accept-Language` → default) and
  maps rows through `resolveTranslation`, so only one language leaves the server.
- **Catalogue overlay (optional)** — `i18nMessages` plus `loadCatalog`/`loadCatalogs`/
  `saveCatalog`, `catalogQuery`/`parseCatalogLocales` for the project's explicit
  `defineAuthorizedHandler` route, and `hydrateCatalogs` on the client
  (`@facilis.dev/i18n-db/client`, drizzle-free) merging database rows over `locales/*.json` per
  key.

---

### 5.10 `@facilis.dev/storage`

Content-addressed binary storage for files uploaded by a generated app (D-053), wired into
the request runtime in D-116; opt-in at-rest encryption is D-117. Bytes are addressed by the
sha-256 hex digest of what the driver stores (plaintext normally, ciphertext when encryption is
on) and never stored in Postgres; a `facilis_files` row is the metadata, and a generated
`fileLinks` table attaches a row to its parent entity (§5.2).

**Configuration.** `facilis.config.ts` carries only the non-secret half; every key has a
default, so a project that never declares the section still gets working dev storage:

```typescript
storage: {
  driver: "local" | "s3"          // default "local" (dev); "s3" in production
  bucket: string | null            // required when driver is "s3"
  region: string | null            // required when driver is "s3"
  endpoint: string | null          // S3-compatible endpoint (R2, MinIO); null = AWS S3
  forcePathStyle: boolean | null   // null = driver default (virtual-hosted on AWS)
  maxUploadBytes: number           // default 10 MiB; hard cap 100 MiB
  tokenTtlSeconds: number          // default 300; max 24 h
  encryption: { enabled: boolean } // default false; key material is env-only (D-117)
}
```

| Concern | Decision |
|---|---|
| dev | `driver: "local"` writes `<project>/.facilis/binary/<hh>/<hash>` through the project filesystem, so the VFS/OPFS mirror persists it; the directory is self-ignored for git |
| prod | `driver: "s3"` — S3-compatible bucket, key `blobs/<hash>` (AWS S3, Cloudflare R2, MinIO; one SigV4 driver, no SDK) |
| secrets | environment only, never config: `FACILIS_S3_ACCESS_KEY_ID`, `FACILIS_S3_SECRET_ACCESS_KEY` (optionally `FACILIS_S3_SESSION_TOKEN`) and `FACILIS_STORAGE_SECRET`, the download-token HMAC key required in production; at-rest encryption adds the `FACILIS_STORAGE_ENCRYPTION_*` keys only when it is enabled (below) |
| boot | the runtime boot configures the driver (local in dev, S3 in production) and the `facilis-context` middleware exposes it as `ctx.storage`. A production boot with `driver: "local"` refuses storage (`storage_local_in_production`), an S3 driver without `FACILIS_S3_ACCESS_KEY_ID`/`FACILIS_S3_SECRET_ACCESS_KEY` is `storage_s3_credentials_missing`, production without the token secret is `storage_secret_missing`, and an unexpected driver-construction failure is `storage_boot_failed`. Each is a boot warning, not a boot failure: `ctx.storage.available` is false and the file routes answer `storage_unavailable` (503) while the rest of the app keeps working |
| encryption | opt-in at-rest encryption: `storage.encryption.enabled` (default `false`, D-117); only the boolean is config, the key material is environment only (below). The app encrypts while it streams, before the driver sees the bytes — AES-256-GCM envelope encryption with a random 256-bit per-blob DEK wrapped by the project's KEK, 1 MiB chunks and a self-describing `FACILIS1` header (version 1, key id, chunk size, wrap nonce, wrapped DEK). There is no plaintext length or chunk count in the header: each chunk's AAD binds the full header, its index and a final-chunk flag, so a tampered, reordered or truncated blob fails authentication without the encryptor knowing the size up front (the encryptor holds at most one chunk) |
| encryption keys | environment only and required when encryption is enabled: `FACILIS_STORAGE_ENCRYPTION_KEY` (32-byte KEK, base64 or 64-character hex), `FACILIS_STORAGE_ENCRYPTION_KEY_ID` (optional active-key label, default `primary`; `/^[A-Za-z0-9._-]{1,64}$/`) and `FACILIS_STORAGE_ENCRYPTION_RETIRED_KEYS` (optional JSON object `{ keyId: key }`, decrypt-only). Dev needs an explicit key too: there is no per-boot random KEK, because blobs would become undecryptable after a restart |
| encryption boot | enabled without a key is the `storage_encryption_key_missing` boot warning; an unparseable key, an invalid key id or malformed retired-keys JSON is `storage_encryption_key_invalid`. Like the other `storage_*` warnings they never fail the boot: `ctx.storage.available` is false and the file routes answer `storage_unavailable` (503) while the rest of the app keeps working |
| drivers | package API: `createLocalStorage({ rootDir })`, `createS3Storage({ bucket, region, endpoint?, ... })`, `createEncryptedStorage({ driver, keys })` (the streaming envelope wrapper, D-117), `contentHash` and the token helpers; `put(source)`/`get(hash)` stream and `put` is idempotent per content hash |
| content addressing | the content hash is sha-256 of the **stored** bytes: plaintext when encryption is off, ciphertext when on. Encrypted mode therefore disables dedupe across uploads (equal plaintexts become distinct blobs) while `facilis_files.size` and `maxUploadBytes` stay the plaintext size |
| encryption downloads | with encryption on there is no S3 presigned redirect: the bucket holds only ciphertext, so `createEncryptedStorage` exposes no `signedGetUrl` and `sendStoredFile` always proxies through the app, decrypting while it streams. S3 server-side encryption (SSE-S3/SSE-KMS) is orthogonal and can be layered underneath — it protects the bucket, while this layer protects a copied body or a bucket reader |
| encryption rotation | set a new active key (`FACILIS_STORAGE_ENCRYPTION_KEY`/`_KEY_ID`) and move the previous one into `FACILIS_STORAGE_ENCRYPTION_RETIRED_KEYS`: every blob names the key that wrapped its DEK, so retired keys keep decrypting old blobs while new uploads use the active key. Enabling encryption on a project that already holds plaintext blobs refuses them (the decrypt step throws and the download fails — there is no plaintext fallback), so they must be re-uploaded; there is no online re-encryption, and D-053/D-116's immutable-body/no-GC rule is unchanged |
| streaming | the framework's storage/crypto/download path never buffers the file: `StorageApi.put` takes a byte stream and the drivers hash (and, when enabled, encrypt) while writing; `get` validates the hash and returns a byte stream. The platform multipart parser (`request.formData()`) materializes the uploaded form once, bounded by `maxUploadBytes`, before `storeUpload` streams the file into storage — uploading is not zero-copy for the whole request. `sendStoredFile` returns the plaintext stream as the response body with `content-length` from the plaintext size in `facilis_files`. The local driver hashes into a temp file and renames it into place; the S3 PUT stages the upload stream (ciphertext when encryption is on) to a `0600` temp file while hashing and counting it — SigV4 needs the payload hash and length — uploads from that file and deletes it. In encrypted mode the encryptor holds at most one 1 MiB chunk (one is held back to know whether it is final) |
| handler surface | `ctx.storage: StorageApi` (`kind`, `available`, `maxUploadBytes`, `put(source)/get(hash)` as byte streams, `exists/delete`, `buildDownloadUrl`, `verifyDownloadToken`, optional `presignedGetUrl` — absent when encryption is on); a route that declares a `form` schema instead of a `body` gets the parsed multipart body as `ctx.form` |
| helpers | `@facilis.dev/nitro/storage` exports `storeUpload({ event, db, storage, auth, file })` — enforces `maxUploadBytes` from the file's size, streams the file into storage after the platform parsed the multipart form once, inserts the `facilis_files` row and returns `{ id, name, mime, size, url }` (or a `Response` rejection) — and `sendStoredFile({ db, storage, fileId, token, tenantId, responseName? })`, which verifies the token and returns the plaintext as a streamed response body with `content-length` from the stored plaintext size (dev, and any encrypted deployment) or redirects to a driver-presigned S3 GET (prod with encryption off) |
| template routes | `POST /api/todos/:id/files` (session + `storeUpload`, then the route inserts the generated link row), `DELETE /api/todos/:id/files/:fileId`, and `GET /api/files/:id?token=…` (permission `[]`, token-only); `GET /api/todos` carries each todo's attachments with a freshly signed URL (`null` when no driver booted) |
| access | the download route verifies a short-lived HMAC token carrying `fileId`, `tenantId`, `subject` and `expiresAt` (`buildDownloadUrl`, default 5 min). GET is token-only so `<img src>` and shared links work without a cookie; every mutation stays session-authenticated |
| multipart contract | `form` and `body` are mutually exclusive on `defineAuthorizedHandler`; a multipart request is consumed once by the wrapper, and the route validates fields with Zod while `maxUploadBytes` is enforced before the body is stored. A rejected upload is `file_too_large` (413) or `invalid_input` (400) |
| response headers | the stored mime is served with `x-content-type-options: nosniff`, an attachment `content-disposition`, `content-security-policy: sandbox` and `cache-control: private`, so user content never renders as a privileged same-origin page |
| errors | `file_too_large` (413) and `storage_unavailable` (503) join the core error registry (§7.4); the rest of the API is unaffected when storage is down |
| metadata | `facilis_files` — RESTRICTIVE `tenant_isolation` plus the PERMISSIVE `facilis_files_tenant_access` insert gate (a restrictive policy alone denies `facilis_app` the insert, D-008) — and the generated `fileLinks(parent, …)` tables, each with a restrictive tenant policy and the permissive `parent_access` inheritance (§5.2) |
| cleanup | no GC yet: bodies are immutable and deduplicated in plaintext mode (encrypted blobs are unique per upload), so orphans cost space only for content no longer referenced |

### 5.11 `@facilis.dev/analyze`

Zero-build static analysis of the project's declarative DSL (D-092). It reads a path → source
map with an injected `Parser` and returns the fact model — routes, config,
tables/columns/policies, FK and `relations()` edges, pages/consumers, page prerender
eligibility (`prerender-eligible` plus the ineligibility reasons `private-api`,
`auth-guarded`, `unknown-security`, `dynamic-path`, `redirect` — D-202), per-file module facts
(imports, literal `t()` keys, bare calls), locale catalogs — plus diagnostics and the single
project graph, **without executing project code**. The main entry is browser-safe and has no
runtime parser dependency; adapters live on subpaths: `./node` (oxc-parser native/wasm, CLI
and CI) and `./fs` (the Node filesystem loader, no parser). The IDE worker supplies the browser
wasm parser; `@facilis.dev/nitro` supplies `rolldown/utils` because the generated project's Vite
config runs inside the WebContainer, where only the bundler's oxc is proven to load. Unknown
values are explicit (`null`/unknown entries, never defaults), the DSL is forced by the
`defineAuthorizedHandler`/`defineConfig`/`pgTable`/`api()`/`t()` contract, and the runtime
wrapper remains the security boundary. Used by the IDE project graph and patch validation, the
AI validator, and the Nitro OpenAPI facts. The browser IDE supplies the installed framework declarations it would otherwise lack by inlining `@facilis.dev/auth` and `@facilis.dev/db`'s source at build time (D-130), so re-exported framework tables and their edges reach the graph without a `node_modules` crawl. It also reports `import-cycle` (warning) once per strongly connected component of the project's static import/re-export graph, naming a representative cycle path capped at eight entries; framework and `node_modules` overlays are excluded, and a self-import is a one-node cycle (D-217).

### 5.12 `@facilis.dev/frontend`

The UI stack's **dependency and stylesheet surface** — not a component kit and not a resurrection of
the v1 `@facilis.dev/ui` (D-096): the components stay copied into the project's
`src/components/ui` (D-090). A generated project declares this package instead of
`@base-ui/react`, `clsx`, `tailwind-merge`, `class-variance-authority`, `lucide-react`,
`sonner`, the Geist fontsource packages and `tailwindcss` (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).

Exports:

- Root: `cn` plus `clsx`, `twMerge`, `cva` and their types (`ClassValue`, `VariantProps`); the
  Base UI parts the templates copy under a `Base` prefix (`BaseButton`, `BaseCheckbox`,
  `BaseDialog`, `BaseInput`, `BaseSelect`, whose type namespaces carry through — `BaseDialog.Popup.Props`
  resolves); the icon surface the templates use (`ArrowLeft`…`Zap`, plus the `LucideIcon` type);
  and the toast hooks (`toast`, `Toaster`, `ToasterProps`, `toastClassNames`).
- `./styles.css`: the single route to `@import "tailwindcss"` for a project. It also imports the
  Geist fonts, defines the `data-theme` dark variant (`@custom-variant dark`), the
  `@utility toast-surface` role-token hook the copied `Toaster` applies, and registers
  `@source "./dist"`.

`@source` is load-bearing: Tailwind v4 does not scan `node_modules`, so a class written only in this
package reaches a project's CSS only through that registration. `packages/frontend/src/styles.test.ts`
builds a fixture and turns red when it breaks or drifts. `react` stays an optional peer, so the project
keeps the single React instance it declares, and the package owns `tailwindcss`'s exact version (§4.2).
A project's own `src/styles.css` imports the package entry first and keeps its `@theme` mapping,
palettes and base layer local.

### 5.13 `@facilis.dev/vite`

The **Vite preset**: one import in a project's `vite.config.ts` instead of the four decisions
every example repeated (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).
It owns `@vitejs/plugin-react`, `@tailwindcss/vite` and `tailwindcss` at the repository's exact
pins; `vite` stays a peer, and the project declares it.

Exports:

- Root: `facilis(options?)` — the full-stack config. It composes `tailwindcss()`, the
  framework's `facilis()` (§5.6, which mounts Nitro) and `react()`, and returns the framework
  defaults: `cacheDir: ".vite-cache"` (§4.2 — the VM never mirrors `node_modules`, so the
  optimizer cache must live at the project root), the `~` project-root alias, port 3000 with
  `strictPort`, and the dev vhost allowlist (DEV.md §4).
- `./static`: `staticApp(options?)` — the static-template config: `tailwindcss()`, `react()` and
  the same defaults, without the Nitro mount. The project passes its build-time `prerender()`
  pass through `plugins` (D-202), because that allowlist is the project's declared surface,
  analyzed statically and edited by the IDE (`docs/FRONTEND.md` §11).
- Both accept `config` (a partial Vite config merged over the defaults) and `plugins` (project
  plugins composed after the preset's own), so a project keeps only its own overrides.

A preset returns a plain config object, never a callback: the config file stays loadable by
Node's native ESM loader (`vite --configLoader native`) with no transform step of its own. The
package is a **build** dependency of a generated project — the example declares it in
`devDependencies` and the IDE copies it into the generated manifest with the package's own
exact released version (§4.2). The preset and `@facilis.dev/frontend` must agree on the
`tailwindcss` version; the IDE build refuses to compile a template when they disagree (§4.2).

### 5.14 `@facilis.dev/app`

The **app shell**: the router a project imports instead of declaring `react-router-dom`
(D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface). The root entry is a
re-export, never a wrapper — the declarative surface the contract exposes, from the one copy the
package owns.

Exports:

- Router, verbatim from `react-router-dom` v7 in declarative mode: `BrowserRouter`, `Routes`,
  `Route`, `Navigate`, `Outlet`, `Link`, `NavLink`, `StaticRouter`, `useLocation`,
  `useNavigate`, `useParams`, `useSearchParams` (plus `useHref`, `useMatch`,
  `useResolvedPath`) and the `Location`/`NavigateFunction`/`NavigateOptions`/`Params`/
  `Path`/`To` types. The data-router API (`createBrowserRouter`, `RouterProvider`) stays out:
  the contract is one explicit route table in `app.tsx` (docs/FRONTEND.md §2), never a second
  routing model.
- `appBasePath(pathname?)`: `"/preview/<port>"` inside the IDE preview, `""` elsewhere, derived
  from the pathname with a numeric port only — the rule the dev shim applies too (D-237). The
  router's `basename` and the project's fetch wrapper read the same value.

`react` and `react-dom` are optional peers (`^18 || ^19`): a Facilis package never pulls a
React runtime into a project, and the project keeps the single instance it declares.
`react-router-dom` is an exact pinned dependency of this package, so the install tree carries one
router; a router major is a breaking change of `@facilis.dev/app` — for a 0.x package, a minor
bump — never a patch. The analyzer classifies the specifier as the router wherever it classifies
`react-router-dom` (`packages/analyze/src/router-specifiers.ts`), so route-table, screen and
render-guard facts are identical through either entry point, and a project that still imports the
bare package keeps working.

## 6. Project Introspection and the Dev Control Plane

### 6.1 Analyzer Facts

The Studio's project facts — config, routes, tables, views, pages, locale catalogues, graph,
diagnostics and the declared security surface — come from `@facilis.dev/analyze` over the
project's VFS sources (D-092). The analyzer is the single source of static facts: the IDE reads
the same source bytes the runtime does, and the AI validator consumes the same `Analysis` plus
only `package.json` and `tsconfig.json` (installed packages and path aliases). No HTTP manifest
projection exists: `/__facilis/manifest` and `/__facilis/manifest/revision` were retired
(D-20261218-retire-the-manifest-endpoint). Boot and runtime warnings are operator log lines
(§8.7), not an HTTP payload.

### 6.2 Retired Runtime Manifest

The manifest envelope, section filter, summary, ETag and revision-poll contracts are gone with
the endpoint. Their data is either analyzer facts, the live schema endpoint below, or a log
line; there is no compatibility surface to preserve in a 0.x release.

### 6.3 Dev Control-Plane Endpoints

| Endpoint | Purpose | Payload |
|---|---|---|
| `/__facilis/health` | Dev liveness probe (production uses `/__facilis/probe`, §6.11); the framework revision feeds the cheap freshness poll | `{ status, bootedAt, revision }` |
| `/__facilis/dev/schema` | Code ↔ live schema + typed drift (§11.1, D-083) | `{ code, live, drift, warnings }` |
| `/__facilis/dev/query` | Read-only SQL console (§11.2, D-097) | `{ columns, rows, rowCount, elapsedMs, truncated }` |
| `/__facilis/dev/view` | Create/replace a view; optional declared permission (§11.2, D-097/D-098) | `{ name }` |

### 6.4 Error Model

| Status | When |
|---|---|
| 200 | The endpoint answered |
| 403 | Origin mismatch |
| 404 | production (`NODE_ENV` not `development`/`test`, D-146) or disabled feature |
| 503 | The runtime has no usable database / the framework failed to start |

**Partial failure is data, not 500.** A broken `db/schema.ts` is reported by the analyzer
diagnostics and by the schema endpoint's drift/warnings, never as a manifest section.

### 6.5 Revision Hashing

`/__facilis/health` carries `revision` = SHA-1 of concatenated hashes of:

- `facilis.config.ts` content
- Sorted list of the schema entry and its imports — the entry resolves in one order, `db/schema.ts` then `db/schema/index.ts` (the order the project's `~` alias resolves, D-20261213/#350), and the discovered paths are hashed with their content, so moving the schema changes the revision
- Generated OpenAPI spec JSON
- Sorted `node_modules/*/manifest.*` for block packages — reserved, always empty (D-131)
- Sorted `locales/*.json`

No file watchers required. Recomputed on every request.

### 6.6 Caching Strategy

- The Studio polls `/__facilis/health` every 2s while visible and refreshes the live schema when
  the revision changes.
- Static project facts are recomputed by the analyzer when the VFS snapshot changes; there is no
  manifest cache or HTTP invalidation path.

### 6.7 Boot Lifecycle

| State | `/__facilis/health` | Studio |
|---|---|---|
| Vivari not booted | unreachable | Show "Booting…" |
| Vite starting | unreachable | Retry with backoff |
| Vite up, Nitro worker starting | unreachable / non-200 | Retry with backoff |
| Vite up, schema broken | 200 | Entity explorer surfaces analyzer/dev-schema diagnostics; AI degrades |
| Vite up, OpenAPI off | 200 | OpenAPI panel shows "enable openAPI" |
| Vite up, all good | 200 | All panels live |

### 6.8 Security

- Dev-only guard: production (`NODE_ENV` not `development`/`test`) → 404 (D-146)
- Origin allowlist: only the Vivari preview origin
- No secrets in any dev endpoint payload; `facilis.config.ts` must never contain them.
- Boot warnings go to the operator log through the logging pipeline (§8.7), never to a browser
  response.

### 6.9 Route Metadata Extraction

`x-db-tables` and `x-db-columns` are emitted by `defineAuthorizedHandler` via `defineRouteMeta`.

**Phase 0 result (verified, 2026-10-25): Nitro's scanner only accepts a *top-level* `defineRouteMeta` call. A call inside the wrapper is invisible to it, so the native path does not work (A16 = fail).** `@facilis.dev/nitro` therefore ships a framework-owned static pass that reads the wrapper config into a virtual module, plus a facade that merges it into Nitro's generated spec and serves it at `/_openapi.json`. Nitro's own spec stays intact on an internal dev-only route (`/__facilis/openapi.json`).

**Implementation (2026-11-04, D-092/D-093).** The pass is `@facilis.dev/analyze`'s route facts, not
a Nitro-local scanner: `packages/nitro/src/route-metadata.ts` maps `RouteFact[]` to the
OpenAPI contract and `packages/nitro/src/rolldown-parser.ts` injects `rolldown/utils`
as the parser. That parser choice is deliberate: the generated project's Vite config is loaded
inside the WebContainer with `--configLoader native`, where only the bundler's oxc is proven to
load, so `@facilis.dev/nitro` must not pull `@facilis.dev/analyze/node` (oxc-parser) into the VM. The
same facts list route files even when the wrapper is missing (integrity view), update when any
project source file changes (config and imported consts are analyzer input), and never guess:
an unreadable field becomes `unresolved` and is omitted from the operation (plus an
`x-facilis-warning`) instead of being published. The metadata virtual module is owned by the
`facilis()` **Vite plugin**, not by a Nitro virtual module — inside the Nitro environment,
Nitro's virtual plugin resolves that id before user plugins and served stale metadata across
edits (HMR broke). The facade answers `200` with an `openapi-unavailable` warning when Nitro's
generator is disabled, and `404` in production unless `openAPI.production` is enabled.
Behavior changes vs the old scanner: same-file and one-hop imported consts are resolved;
wrapper-less routes are listed with `security: "unknown"`; permissions are arrays; methods
outside core's five are omitted with a warning; there is no `defineRouteMeta` fallback.
`x-cross-site: true` (D-141) is emitted only when the wrapper declares `crossSite: true`; the
same value appears as `RouteMeta.crossSite`. A `crossSite` route with a non-empty permission is
reachable only with a Bearer token, so the operation declares `security: [{ bearerAuth: [] }]` and
the document gains `components.securitySchemes.bearerAuth` only when such a route exists (D-142).

### 6.10 Production Telemetry Surface (D-203)

The framework also owns one **production** surface that is not part of this section's dev-only
endpoint family: the telemetry ingestion route the app uses to export OpenTelemetry data to the
operator's own collector (D-203). It is mounted only when the build-time deploy options enable
telemetry (D-063/D-064), it answers `404` whenever telemetry is disabled — including in every
non-production environment — and it is write-only: `POST` only, no read or query counterpart,
no application data in the response and none accepted beyond the payloads the app itself emits.
The browser carries only a public write-only tenant key; the collector credential stays
server-side.

Invariant 6 is unchanged. Everything described in §6.3 and §11.4 stays dev-only and keeps its
production `404` guard (§6.8, §8.5), and dev stays local (D-200): inside the
WebContainer/preview no telemetry leaves the machine. The route class itself — its gates and its
relationship to invariant 1 — is defined in §8.8.

Frontend RUM is framework-owned too (D-209): `@facilis.dev/rum` emits the Core Web Vitals as
`browser.web_vital` spans (the `browser.web_vital.name`/`.value`/`.rating` triple of the
Development-status semconv, pinned and adapted to spans because this class accepts spans only),
errors as `browser.error` spans carrying `error.type` and `facilis.rum.source` — never a
message, stack or reason value — plus document-load and fetch/XHR spans. It exports OTLP/JSON to
this same ingestion route with the public tenant key, and propagates `traceparent` to the app's
own origin only, never third parties. It is enabled only at build time by the deploy telemetry
options (`FACILIS_TELEMETRY_ENABLED` + `FACILIS_TELEMETRY_FE` + the tenant key), is production-only, and
is completely silent in dev/WebContainer (D-200). URLs are scrubbed client-side as defense in
depth; the §8.8 attribute allowlist remains the gate.

### 6.11 Production Liveness Probe (D-20261218-framework-probe-and-openapi-path)

The framework also owns one unauthenticated **read** production surface:
`GET /__facilis/probe`. It is mounted in every environment like telemetry and answers
`200 { "status": "ok" }` with `cache-control: no-store` as long as the Nitro worker can
answer. It reads no database, file, secret or revision: it is a liveness signal, not a
readiness check. The dev-only `/__facilis/health` (§6.3, 404 in production) remains the
richer development liveness probe used by the headless gates.

---

## 7. Type Reference

### 7.1 `FacilisConfig`

```typescript
interface FacilisConfig {
  release: { ref: string }
  db: {
    tenantColumns: string[]
    ownerColumns: string[]
  }
  i18n: { defaultLocale: string; locales: string[] }
  nitro: Record<string, unknown>     // pass-through Nitro options; framework defaults underneath (D-034)
  prerender: {                   // D-202; opt-in allowlist, default { routes: [] }
    routes: string[]             // absolute page paths to prerender; param-free, public/static only
    origin?: string              // absolute origin; enables canonical links + sitemap.xml
  }
  auth: {
    permissions: string[]
    roles: Record<string, string[]>      // role name → permission list; "*" is wildcard
    defaultRole: string                  // assigned on registration
    sessionDurationMs: number
    sso: {                               // D-120; every key has a default
      providers: SsoProvider[]           // oidc | oauth2 | saml; secrets only as ENV VAR names
      failureRedirect: string            // same-origin path, default "/login"
      stateTtlMs: number                 // login-attempt lifetime, default 10 min
    }
    passkeys: {                          // D-20261206/D-20261207; every key has a default
      enabled: boolean                   // expose /api/auth/passkey/**; default false (starter: true)
      rpName: string                     // relying-party name shown by the platform, default "Facilis app"
      rpId?: string                      // default: hostname of publicOrigin/request origin
      origins: string[]                  // extra accepted origins (preview, staging); default []
      enforcement: "off" | "enrolled" | "all" // who must sign in with a passkey; default "off"
      emailRecovery: boolean             // single-use emailed link; default false; needs the D-156 webhook
    }
    totp: {                              // D-20261211; every key has a default
      enabled: boolean                   // expose /api/auth/totp/**; default false (starter: true)
      enforcement: "off" | "required"    // "required" refuses a password login for an account
                                         // without a confirmed credential (403
                                         // totp_enrollment_required); default "off"
    }
    verification: {                      // D-156; every key has a default
      enabled: boolean                   // blueprint login requires a verified email; default false
      tokenTtlMs: number                 // link lifetime, default 86400000 (24 h), max 30 days
      successRedirect: string            // same-origin path, default "/login" (?verified=1 appended)
      failureRedirect: string            // same-origin path, default "/login" (?verify_error=code appended)
    }
    apiClients: {                        // D-142; every key has a default
      enabled: boolean                   // expose POST /api/auth/token, default false
      tokenTtlMs: number                 // access-token lifetime, default 3600000
      rateLimit: {                       // D-143; token exchanges per client id
        windowMs: number                 // fixed window length, default 60000
        maxRequests: number              // exchanges allowed in a window, default 30
      }
    }
  }
  jobs: {
    maxConcurrent: number      // attempts executing at the same time (default 2)
    maxAttempts: number        // total attempts per job; 1 = no retry (default 1)
    retryDelayMs: number       // base delay of the retry backoff (default 5000)
    retryMaxDelayMs: number    // ceiling the backoff doubles up to (default 300000)
    timeoutMs: number          // wall-clock bound of one attempt (default 30000)
    pollIntervalMs: number     // scheduler tick, minimum 100 (default 1000)
    persist: boolean           // keep the queue in facilis_jobs (default true)
    retentionDays: number      // delete finished rows older than this; 0 = off (default 30)
    retentionMaxRows: number   // newest N finished rows per table; 0 = off (default 1000)
    retentionSweepMs: number   // retention sweep interval, minimum 1000 (default 3600000)
  }
  storage: {                   // D-116/D-117; every key has a default, secrets stay in env (§5.10)
    // The target (driver, bucket, region, endpoint, path style) is runtime config (D-224).
    maxUploadBytes: number     // default 10 MiB; hard cap 100 MiB
    tokenTtlSeconds: number    // download-token lifetime, default 300 s; max 24 h
    encryption: { enabled: boolean }  // at-rest encryption, default false; keys stay in env (D-117)
  }
  logging: {                   // D-119; every key has a default, level and sink stay in runtime/env
    access: boolean            // one access entry per authorized request, default true
    errors: boolean            // server-side error entries, default true
    includeUserAgent: boolean  // default false
  }
  security: {                  // D-141; request-origin policy for unsafe methods
    trustedOrigins: string[]   // absolute http(s) origins allowed as same-site callers; default []
  }
  client: {                    // D-20261206; declared client capability policy, default []
    capabilities: {            // each kind at most once; reasons non-empty after trimming
      kind: "camera" | "microphone" | "geolocation" | "notifications" | "clipboard-read" | "clipboard-write"
      reason: string           // why the app asks; the DSL call site must carry the same reason
    }[]
  }
  egress: {                    // D-229; the dev-only bridge's whitelist, off by default
    // A host, method or header that is not declared here is never bridged. Build mode installs
    // nothing: the section describes the preview, not a deployed runtime.
    enabled: boolean           // default false; false leaves every server-side fetch untouched
    targets: {                 // default []; ids and origins must be unique
      id: string               // the name in the bridge path: 1-32 lower-case letters/digits/dashes
      origin: string           // scheme + host + optional port, http(s) only, no path or wildcard
      methods: string[]        // default ["GET", "HEAD"]; POST/PUT/PATCH/DELETE are explicit opt-ins
      headers: string[]        // default ["accept", "content-type"]; cookie/set-cookie never forwarded
    }[]
  }
  runtime: {                   // D-224: the server surface a deployment can override
    // Each key maps to FACILIS_<UPPER_SNAKE(key)>. Precedence: this value < process env at boot.
    // Every key the framework reads must be declared here with a literal or a secret marker, or the
    // build fails (runtime-key-unset / runtime-key-missing). No framework default is merged.
    // Input form: Secret<T> is the marker { secret: true }, never a value; the resolved config holds a
    // SecretString box (reveal() only; toJSON/toString/inspect answer "[redacted]").
    // database (D-068): a databaseUrl implies "postgres" and wins over databaseMode
    databaseMode: "pglite" | "postgres" | "json"   // FACILIS_DATABASE_MODE
    databaseUrl: Secret<string>                    // FACILIS_DATABASE_URL
    // operator logging (D-119): level is the project default, the sink/dir belong to the operator
    logLevel: "debug" | "info" | "warn" | "error"  // FACILIS_LOG_LEVEL
    logSink: "auto" | "stdout" | "file" | "both"   // FACILIS_LOG_SINK
    logDir: string | null                          // FACILIS_LOG_DIR
    logMaxBytes: number                            // FACILIS_LOG_MAX_BYTES
    logKeep: number                                // FACILIS_LOG_KEEP
    logTrustProxy: boolean                         // FACILIS_LOG_TRUST_PROXY
    // binary storage (D-116/D-117): the keys are secrets, never in the file
    storageDriver: "local" | "s3"                  // FACILIS_STORAGE_DRIVER
    storageSecret: Secret<string>                  // FACILIS_STORAGE_SECRET
    s3Bucket: string | null                        // FACILIS_S3_BUCKET
    s3Region: string | null                        // FACILIS_S3_REGION
    s3Endpoint: string | null                      // FACILIS_S3_ENDPOINT
    s3ForcePathStyle: boolean | null               // FACILIS_S3_FORCE_PATH_STYLE
    s3AccessKeyId: Secret<string>                  // FACILIS_S3_ACCESS_KEY_ID
    s3SecretAccessKey: Secret<string>              // FACILIS_S3_SECRET_ACCESS_KEY
    s3SessionToken: Secret<string>                 // FACILIS_S3_SESSION_TOKEN
    storageEncryptionKey: Secret<string>           // FACILIS_STORAGE_ENCRYPTION_KEY
    storageEncryptionKeyId: string                 // FACILIS_STORAGE_ENCRYPTION_KEY_ID; default "primary"
    storageEncryptionRetiredKeys: Secret<Record<string, string>> // FACILIS_STORAGE_ENCRYPTION_RETIRED_KEYS (JSON keyId -> key)
    // deployment identity
    publicOrigin: string | null                    // FACILIS_PUBLIC_ORIGIN
    tenantId: string | null                        // FACILIS_TENANT_ID
    deploymentId: string | null                    // FACILIS_DEPLOYMENT_ID
    // auth bootstrap and email verification (D-150, D-156)
    initialAdmin: string | null                    // FACILIS_INITIAL_ADMIN
    initialAdminToken: Secret<string>              // FACILIS_INITIAL_ADMIN_TOKEN
    emailWebhookUrl: string | null                 // FACILIS_EMAIL_WEBHOOK_URL
    emailWebhookToken: Secret<string>              // FACILIS_EMAIL_WEBHOOK_TOKEN
    // telemetry (D-203, D-209)
    telemetryEnabled: boolean                      // FACILIS_TELEMETRY_ENABLED
    telemetryEndpoint: string | null               // FACILIS_TELEMETRY_ENDPOINT
    telemetryOrigins: string[]                     // FACILIS_TELEMETRY_ORIGINS (JSON)
    telemetrySampling: number                      // FACILIS_TELEMETRY_SAMPLING
    telemetryService: string | null                // FACILIS_TELEMETRY_SERVICE
    telemetrySpansPerMin: number                   // FACILIS_TELEMETRY_SPANS_PER_MIN
    telemetryTenantKey: Secret<string>             // FACILIS_TELEMETRY_TENANT_KEY
    // development only
    stateDir: string | null                        // FACILIS_STATE_DIR
  }
  public: {                    // D-224: baked into the client bundle at build time; never a secret
    // Each key maps to FACILIS_PUBLIC_<UPPER_SNAKE(key)>, read by the build only. A browser has no
    // environment and nothing can change these after the bundle exists. Secrets are a type error here.
    appName: string
    apiBaseUrl: string
    features: Record<string, boolean>
  }
}
```

**`egress` is a dev-only bridge, not a deployment value (D-229).** The declaration is the
whitelist: the adapter rewrites only an absolute URL whose origin is a declared target, only for a
declared method, and forwards only the declared headers. In `serve` mode a Nitro runtime plugin
wraps the project's `fetch` and sends the call through `<ide-origin>/__facilis/dev/egress/<id>/…`,
where the IDE's stateless handler applies its own exact-origin, method and header allowlists plus the
deployment's `network.egress` gate. A production build registers no plugin, so the call is an
ordinary server-side fetch and the bundle contains no adapter; a dev server started outside the IDE
has no IDE origin and is left untouched. `cookie` and `set-cookie` never cross, a redirect is never
followed, and the bridge buffers no body in either direction.

**`runtime` and `public` are declared and statically verified (D-224).** The analyzer reads the
declared keys from the file and the read sites from the project's code, and reports
`runtime-key-undeclared` (a key read but not declared), `runtime-key-unset` (declared without a
literal and without a secret marker), `runtime-key-missing` (a system package requires it and the file
does not declare it), `runtime-key-server-only` (a `runtime` key read from client-reachable code, or a
`public` key read through `ctx.runtime`) as errors, and `runtime-key-unused` as a warning; a direct
`process.env` read in project code is the warning `no-direct-env`. The
framework exports one `runtimeRequirements` table from `@facilis.dev/core` (key, surface, secret,
optional condition over static config values) and a gate holds the shipped examples and the IDE
template to it. `ctx.runtime` is
server-only; `publicConfig()` is the only client accessor. `import.meta.env.VITE_*` stays Vite's
passthrough for third-party libraries (`envPrefix` unchanged — `public` values arrive through the
define), and a read in the project's own `src/**` or `server/**` is the warning `vite-env-direct`,
pointing at `public`.

**The boot validates `process.env` against the declarations (D-224).** A `FACILIS_*` name that
maps to no `runtime` key is a fatal boot error, except the names the framework itself injects:
the build-only switches and `FACILIS_IDE_ORIGIN`, the IDE's dev-only bridge origin (D-233).
They stay out of `runtime`, so an app can neither read nor shadow them.

In development the values come from the environment of the process that runs the app: the
project's `.env` (or `.env.local`), which the dev server loads at boot both in the IDE and
outside it, or the process environment itself; in production the operator sets the same
variables. How the user supplies a secret, and what the assistant must do instead of
handling a value, is [SECRETS.md](./SECRETS.md) (D-20261206).

### 7.2 `BlockManifest`

**Reserved (D-131).** No package ships a block manifest any more; the type stays as a shared
contract type while the runtime manifest endpoint is retired.

```typescript
interface BlockManifest {
  name: string
  version: string
  category: "data" | "form" | "layout" | "auth" | "feedback" | "media" | "other"
  description: string
  propsSchema: Record<string, unknown>       // JSON Schema
  apiHints?: ApiHint[]
  i18nKeys?: string[]
  requiredPermissions?: string[]
  resourceBound?: boolean
}

interface ApiHint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  path: string                                // OpenAPI path template
  role: "reads" | "writes"
}
```

### 7.3 Project Types (manifest retired)

The runtime manifest contract is retired (D-20261218-retire-the-manifest-endpoint); the
shared types that outlived it live in `packages/core/src/project-types.ts` (static project
facts are analyzer facts, D-092). The route and schema shapes below remain the contract of
the OpenAPI facade and the release tooling.

```typescript
interface RouteMeta {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  path: string
  operationId?: string
  summary?: string
  description?: string                        // one English sentence, ≤120 chars, from the wrapper config (AST pass; D-129)
  permission?: string | string[]              // string[] mirrors the handler config
  dbTables: string[]                          // empty = explicit "no DB"
  dbColumns: string[]                         // format: "table.column"
  security: "required" | "optional" | "public" | "unknown"
  crossSite?: boolean                         // true = declared exposed to other origins (D-141; Bearer when a permission is set, D-142)
  sourceFile?: string                         // for editor jump-to
}

interface SchemaSnapshot {
  tables: TableSnapshot[]
  enums?: EnumSnapshot[]                       // enum types referenced by columns (D-158)
}

interface TableSnapshot {
  name: string
  rlsEnabled: boolean
  columns: ColumnSnapshot[]
  foreignKeys: ForeignKeySnapshot[]
  policies: PolicySnapshot[]
  scopeColumn?: { name: string; kind: "tenant" | "owner" }
  primaryKey?: string[]                        // ordered PK columns; empty when none
  indexes?: IndexSnapshot[]
  checks?: CheckSnapshot[]
  uniqueConstraints?: UniqueConstraintSnapshot[]
  unsupported?: UnsupportedDeclarationSnapshot[]  // readable but not renderable: the generator fails closed
}

interface ColumnSnapshot {
  name: string
  type: string
  notNull: boolean
  default: string | null
  isPrimaryKey: boolean                        // also true for a composite PK member (D-158)
  isUnique: boolean
  identity?: "always" | "byDefault"            // not renderable in v1: the generator refuses
  generated?: true                             // computed columns: same fail-closed treatment
}

interface IndexSnapshot {
  name: string
  columns: string[]                             // empty when expression is set
  unique: boolean
  expression?: string                           // single-expression index, rendered verbatim (D-158)
}
interface CheckSnapshot { name: string; expression: string }   // expression already rendered as SQL
interface UniqueConstraintSnapshot { name: string; columns: string[] }
interface EnumSnapshot { name: string; values: string[] }
interface UnsupportedDeclarationSnapshot {
  // check/unique/policy are reached only by the source analyzer (#47): a declaration whose
  // SQL cannot be rendered faithfully fails the plan closed, like an advanced index shape
  construct: "index" | "foreign_key" | "check" | "unique" | "policy"
  name: string
}

interface ForeignKeySnapshot {
  columns: string[]
  targetTable: string
  targetColumns: string[]
  onDelete?: "cascade" | "set null" | "restrict" | "no action"
  onUpdate?: "cascade" | "set null" | "restrict" | "no action"
}

interface PolicySnapshot {
  name: string
  command: "SELECT" | "INSERT" | "UPDATE" | "DELETE" | "ALL"
  using: string | null
  withCheck: string | null
  sql: string
}
```

**Note:** `PolicySnapshot.roles` field was removed in v1.1 — app roles are evaluated via `current_setting('app.roles')`, not Postgres roles.

### 7.4 `defineAuthorizedHandler`

```typescript
interface AuthorizedHandlerConfig<Body = void, Query = void, Params = void, Form = void> {
  permission: string | string[]               // [] for public routes
  body?: ZodSchema<Body>                      // JSON body; mutually exclusive with form
  form?: ZodSchema<Form>                      // multipart fields (name → string | File); D-116
  query?: ZodSchema<Query>
  params?: ZodSchema<Params>
  dbTables: string[]                          // REQUIRED: every table/view the handler may access (D-157)
  dbColumns?: string[]
  rawSql?: { reason: string }                 // allow db.execute (raw SQL) with a declaration; `true` is legacy undeclared surface (D-157/D-226)
  description?: string                     // one English sentence, ≤120 chars (about two lines); source documentation, never a t() key (D-129)
  crossSite?: boolean                      // true = exposed to other origins; with a permission it requires a Bearer token (D-142)
  originCheck?: "enforce" | "skip"         // "skip" only for framework protocol endpoints (SAML ACS); default enforce (D-142)
  rateLimit?: { windowMs: number; maxRequests: number } // per-client, per-route fixed window (D-152); skipped when no client address
}

**`dbTables` is enforced (D-157).** The array declares **every** relation the handler may touch through `ctx.db` and `ctx.sudo`: tables and views, by SQL name (a view is declared by its own name, D-097/D-098; a definer view keeps its declared permission as the gate). It is not documentation: `@facilis.dev/analyze` follows the handler's project-local helper calls and reports an undeclared relation as `route-table-undeclared` (error), a declared-but-unused one as `route-table-unused` (warning), an unresolvable/dynamic relation as `route-table-unresolved` (error) and `db.execute` without `rawSql: true` as `route-raw-sql` (error); the CI route gate (D-154) runs the pass on the shipped examples and the AI validator rule 18 `route-table-declared` rejects a patch that breaks it. At runtime the wrapper **guards** the scoped client and the elevation callbacks: a relation outside the declared set fails closed with `500 table_not_declared`, raw SQL without the flag with `500 raw_sql_not_allowed`, and the violation is audited (`route:table_access`); inside `ctx.sudo` the observed tables must also be within the elevation's `tables`, whose `succeeded` audit entry records the observed set. Package calls are opaque statically (the runtime is the authority). Service API calls (`ctx.tasks`, `ctx.workflows`) count as usage of their fixed table surface (`facilis_tasks`; `facilis_workflows` + `facilis_tasks`) for `route-table-unused`; the undeclared error and the runtime guard stay on `ctx.db`/`ctx.sudo` (D-199).

interface AuthorizedHandlerContext<Body, Query, Params, Form = void> {
  auth: AuthContext | null                    // null only on permission: [] routes
  body: Body
  form: Form                                  // validated multipart fields when declared
  query: Query
  params: Params
  db: PolicyScopedDatabase                    // pre-scoped, guarded, never raw
  rawDb: (options: { reason: string }) => PolicyScopedDatabase // declared, audited escape from the guard (D-226)
  sudo: SudoHandler                           // audited elevation, §8.4.5; requires a session
  system: SystemHandler                       // audited elevation for public/bootstrap routes
  jobs: JobsApi                               // server-only job queue (D-107), no HTTP surface
  storage: StorageApi                         // binary storage, §5.10; degrades when unavailable
  log: FacilisLogger                          // request logger (D-119)
  runtime: FacilisRuntimeConfig               // resolved once at boot, frozen; the only env surface (D-224)
  requestId: string                           // correlation id, set by the logging middleware
}

interface SudoHandler {
  <T>(options: {
    operation: string                         // stable label, never user input
    reason: string                            // why, never user input
    tables: string[]                          // non-empty subset of the route's dbTables
  }, fn: (systemDb: PolicyScopedDatabase) => Promise<T>): Promise<T>
}

interface SystemHandler {
  // Same contract plus the actor; no session required (registration/bootstrap).
  <T>(options: {
    actor: string                             // "system:<job>"
    operation: string
    reason: string
    tables: string[]
  }, fn: (systemDb: PolicyScopedDatabase) => Promise<T>): Promise<T>
}

interface AuthContext {
  userId: string
  roles: string[]
  permissions: string[]                       // already expanded from roles
  sessionHash?: string                        // SHA-256 of the session id (sudo audit, D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role)
  // No tenant: it is the deployment's, set as app.tenant_id for every request and
  // enforced by RLS (D-040), so neither the session nor the request can widen it.
}

interface FacilisLogger {
  debug(message: string, data?: Record<string, unknown>): void
  info(message: string, data?: Record<string, unknown>): void
  warn(message: string, data?: Record<string, unknown>): void
  error(message: string, data?: Record<string, unknown>): void
  /** Appends an audit entry now; never filtered by the diagnostic level (D-119). */
  audit(event: {
    operation: string                         // stable label, never user input
    outcome?: "succeeded" | "failed"
    errorCode?: string
    reason?: string
    tables?: string[]
    details?: Record<string, unknown>         // redacted/capped by the runtime
  }): void
}

interface FacilisHandlerEvent {
  context: { auth?: AuthContext | null; params?: Record<string, string>;
    facilis?: { defaultTenantId?: string } }   // no db: the raw client is not on the handler surface
  req: FacilisRequest
  res?: FacilisResponse
}

function defineAuthorizedHandler<B, Q, P>(
  config: AuthorizedHandlerConfig<B, Q, P>,
  handler: (event: FacilisHandlerEvent, ctx: AuthorizedHandlerContext<B, Q, P>) => Promise<unknown> | unknown,
): EventHandler

interface RawRouteConfig {
  reason: string                              // non-empty: why the protocol cannot use the wrapper (D-226)
  auth: "required" | "none"                   // "none" is the only way to skip the session
  permission?: string | string[]              // forbidden with auth: "none"
  dbTables?: string[]                         // default []
  rateLimit?: { windowMs: number; maxRequests: number }
  description?: string
  confirmed?: { at: string; by: string }      // optional AI-confirmation provenance
}

function defineRawRoute(
  config: RawRouteConfig,
  handler: (event: FacilisHandlerEvent, ctx: RawRouteContext) => Promise<unknown> | unknown,
): EventHandler

function defineServerExtension<T extends object>(
  config: { reason: string; kind?: "plugin" | "middleware" | "module" | "task";
            confirmed?: { at: string; by: string } },
  extension: T,
): T
```

**No ambient client on the handler surface (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role/D-226).** The context middleware attaches the
root client through core's module-private WeakMap, and the wrapper reads it there; the event
carries no database. The handler has exactly three DB surfaces: the policy-scoped `ctx.db`
(session/tenant GUCs and RLS, table-guarded), the declared `ctx.rawDb` (the same transaction,
no relation guard, audited per call) and the audited `ctx.sudo` elevation. Using
`event.context.facilis.db` (removed) or importing `createDb` is reported by the analyzer: the
former as `route-direct-db`, the latter as a forbidden surface import (§9.3 rule 24). A route that
neither uses the wrapper nor declares `defineRawRoute` is not mounted.

**Request-origin gate and media type (D-141).** Before the permission check, an unsafe method
(POST/PUT/PATCH/DELETE) must pass the origin gate: `Sec-Fetch-Site` is authoritative when present
(`same-origin`/`none` allowed, `same-site` only for an origin in `config.security.trustedOrigins`,
`cross-site` rejected), otherwise `Origin` must match the request `Host` or a trusted origin; a
missing `Origin` is a non-browser client and is allowed, `null` is rejected. A rejection is
`403 forbidden`. A route with a `body` schema accepts only `application/json`, one with `form`
only `multipart/form-data`; anything else is `415 unsupported_media_type`, decided before the
body is read. `crossSite: true` skips the gate for that route (an exposed API): with
`permission: []` it is anonymous, with a permission it is reachable only with a Bearer token
(D-142) — a session cookie never crosses origins. `originCheck: "skip"` is the same exemption for
framework protocol endpoints that validate the request themselves (the SAML ACS POST); an
application route must not use it.

**Logging on the context (D-119).** The wrapper records exactly one access entry for every
request exit path (401/403, 400, 503, a handler result or a throw) with method, pathname, status,
duration, request id and the session hash — never a header, a cookie or a body. An unexpected
failure is recorded server-side (name/message/stack) while the client still gets only
`{ code: "internal_error" }`. Routes add their own lines and audit events through
`ctx.log`; audit entries are never level-filtered and the sudo trail is bridged into the same
sink from `@facilis.dev/db` (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role). The output is JSON Lines files
(`<project>/.facilis/logs/`) or stdout — **there is no HTTP endpoint that serves logs**
(D-119).

**Multipart uploads (D-116).** `body` and `form` are mutually exclusive: a route declares one
schema and the wrapper parses exactly that representation (a multipart request is consumed
once). With `form`, the wrapper reads `req.formData()`, collapses repeated names to arrays,
validates against the schema and hands the parsed fields to the handler as `ctx.form`; a
missing or malformed multipart body is `400 invalid_input`. The wrapper caps the body bytes
before parsing (D-153): multipart is bounded by `storage.maxUploadBytes + 1 MiB` (1 MiB when
storage is unconfigured) and an over-cap body is `413 payload_too_large`. `maxUploadBytes` is
still enforced by `storeUpload` before the bytes are stored, so a single oversized file is
`413 file_too_large`. Uploading is not zero-copy: the platform's `formData()` materializes the
multipart form once (bounded by the wrapper cap) before `storeUpload` streams the file into
storage; the framework's storage/crypto path itself never buffers the whole file (D-117).

**Binary storage on the context (D-116).** `ctx.storage` is the ready `StorageApi` from
§5.10 (`available: false` when the boot degraded). Routes never touch a driver directly: they
call `storeUpload`/`sendStoredFile` from `@facilis.dev/nitro/storage` (§5.10) or use
`ctx.storage.put/get` for lower-level work — `put` takes a byte stream and `get` returns one
(D-117). Access control is the route's job; the generated `fileLinks` row is inserted by the
route through `ctx.db`, never by the framework helper.

**Public token-only GET (D-116).** `permission: []` is reserved for genuinely public routes.
The sanctioned data-bearing case is the download route `GET /api/files/:id?token=…`: the
short-lived HMAC token is the credential, the handler verifies it with `sendStoredFile` (which
also streams or redirects) and no session is required, so an `<img src>` and a shared link
work. With at-rest encryption on (D-117) there is no presigned path: the handler always proxies
and decrypts while streaming. A blob stored before encryption was enabled is refused on decrypt
— the download fails instead of ever returning plaintext — so it must be re-uploaded. Every
mutation — upload, delete, attach — stays session-authenticated. The
API error registry is closed (O-002): `file_too_large` is `413`, `payload_too_large` is `413`
(a body over the wrapper's byte cap, D-153), `storage_unavailable` is `503`,
`unsupported_media_type` is `415`, `too_many_requests` is `429` (D-143, D-152) and
`email_unverified` is `403` (correct password, unverified address — D-156).

### 7.5 `AIResponse`

```typescript
interface AIResponse {
  reasoning: string
  files: FilePatch[]
  requires_confirmation: boolean
  notes?: string
  blocked_on?: {
    needs_file?: string[]
    needs_user_input?: string
  }
}

interface FilePatch {
  path: string
  action: "create" | "update" | "delete"
  content?: string                            // whole-file for MVP
}
```

### 7.6 `ValidationResult`

```typescript
interface ValidationResult {
  ok: boolean
  errors: ValidationError[]
  warnings: ValidationError[]
  destructive?: boolean                      // rule 15's predicate: the set drops a table or a column
  surfaceRequests?: SurfaceRequest[]          // declarations the user must confirm before the write (D-226)
}

interface SurfaceRequest {
  surface: "server" | "client"               // which capability vocabulary the request uses
  path: string
  capability: "raw-route" | "server-extension" | "raw-sql" | "raw-db" | "dynamic-code"
    | "camera" | "microphone" | "geolocation" | "notifications" | "clipboard-read" | "clipboard-write"
  reason: string                              // generated by the model, editable in the IDE
  snippet: string                             // the exact declaration line
  line: number
}

interface ValidationError {
  rule: string
  severity: "error" | "warning"
  file: string
  line?: number
  column?: number
  message: string
  fix_hint: string
  excerpt?: string
}
```

### 7.7 `ReleasePreview`

```typescript
interface ReleasePreview {
  from: GitRef
  to: GitRef
  generatedAt: string
  schema: SchemaDiff
  api: ApiDiff | null
  security: SecurityDiff
  breaking: BreakingChange[]
  warnings: ReleaseWarning[]
}

interface GitRef {
  kind: "commit" | "branch" | "tag"
  ref: string
  oid: string
}

interface SchemaDiff {
  plan: SchemaPlan
  summary: {
    addedTables: number; droppedTables: number
    addedColumns: number; droppedColumns: number; alteredColumns: number
    addedPolicies: number; droppedPolicies: number; alteredPolicies: number
  }
}

type RiskClass = "safe" | "careful" | "destructive" | "breaking"

// The generated tag -> tag plan (packages/core/src/schema-plan), verbatim: the same
// batches the release artifact carries (D-158/D-159). The preview never reclassifies it.
interface SchemaPlan {
  batches: SchemaPlanBatch[]
  risk: RiskClass               // max of the batch risks; never "breaking" (the breaking lens owns routes)
  destructive: string[]         // ids of the destructive batches: the artifact's approval list
  problems: SchemaPlanProblem[] // non-empty => batches empty; the release fails closed
}

interface SchemaPlanBatch {
  id: string                    // stable order-derived id, e.g. "001-create-table-users"
  sql: string                   // one statement; batches run in array order
  risk: RiskClass
  requires?: string[]           // preconditions for applying the batch, e.g. "no_null_rows:todos.done"
}

type SchemaPlanProblemCode =
  | "unsupported_declaration" | "unsupported_change" | "policy_unsafe"

interface SchemaPlanProblem {
  code: SchemaPlanProblemCode
  table?: string
  column?: string
  construct?: string            // machine token: "index:<name>", "check:<name>", "enum:<name>",
                                // "identity:<column>", "generated:<column>", "primary_key", "rls"
}

interface ApiDiff {
  added: ApiRouteRef[]
  removed: ApiRouteRef[]
  changed: { before: ApiRouteRef; after: ApiRouteRef; fields: string[] }[]
}

interface ApiRouteRef {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  path: string
  permission?: string | string[]
  // Optional since D-086: a route derived from a filename at an old ref cannot know its
  // tables; an omitted field means "unknown at this ref", never "no tables".
  dbTables?: string[]
  sourceFile?: string // additive, for jump-to
}

interface SecurityDiff {
  policiesAdded: PolicySnapshot[]
  policiesDropped: PolicySnapshot[]
  policiesChanged: PolicyChange[]
  rlsDisabled: { table: string }[]
}

interface PolicyChange {
  table: string
  policy: string
  before: PolicySnapshot
  after: PolicySnapshot
  direction: "narrowed" | "broadened" | "unknown"
}

interface BreakingChange {
  kind: "dropped_table_in_use" | "dropped_column_in_use" | "widened_type_mismatch"
  table: string
  column?: string
  routes: { method: string; path: string }[]
  message: string
}

interface ReleaseWarning {
  kind: "destructive_without_backfill" | "policy_broadened"
  message: string
  related?: string              // the batch id, or "table.policy"
}
```

The schema lens is the **generated tag → HEAD plan**: the same `planSchema` renderer the release
pipeline runs produces SQL batches and risk from the two declared snapshots, with **no database
access**. It **fails closed** wherever the analyzer cannot resolve a declaration, and the CI
artifact for the tag is authoritative; the preview never presents SQL that will not ship. This
supersedes the D-086 premise that the preview could not synthesize SQL (D-158/D-159).

The plan's risk is never `breaking`: drops that routes still read are reported by the breaking
lens, and the panel lifts the **displayed overall risk** to `breaking` when that lens is
non-empty (the artifact plan itself stays verbatim). The preview has no approval flow — approval
is a release act bound to the artifact's `planHash` (D-159); it warns about destructive batches
that ship without a backfill step (`destructive_without_backfill`, `related` = batch id) and
about policies that broaden access (`policy_broadened`, `related` = `table.policy`). Policy
clause visibility comes from the snapshots' rendered policy SQL, not from migration files.

### 7.8 Studio-Only Types

```typescript
interface ProjectRef {
  id: string                                  // SHA-1(remoteUrl + "#" + branch)
  remoteUrl: string
  branch: string
  displayName: string
  lastOpened: string
}

interface OpenProject extends ProjectRef {
  status: "cloning" | "booting" | "ready" | "dirty" | "error"
  opfsPath: string
  gitState: {
    head: string
    ahead: number
    behind: number
    uncommittedFiles: number
  }
  vivariId: string | null
  openFiles: string[]
  activeFile: string | null
}

interface GitHostCredential {
  host: string
  tokenEncrypted: ArrayBuffer                // WebCrypto AES-GCM
  username: string | null
}

interface ProjectRegistry {
  version: 1
  projects: ProjectRef[]
  credentials: GitHostCredential[]
  lastActiveProjectId: string | null
}
```

### 7.9 Job API

The background-job contract (D-107; design reference [`JOBS.md`](./JOBS.md)). A job is an
independent, server-side unit of work: it receives serialized data, always runs in an elevated
context (its own transaction, impersonating the `jobs` service account, audited), and returns
serialized data. The
queue is reachable only from server code, so it is never an HTTP surface of its own.

```typescript
interface FacilisJobsConfig {
  maxConcurrent: number      // attempts running at the same time (default 2)
  maxAttempts: number        // total attempts per job including the first; 1 = no retry (default 1)
  retryDelayMs: number       // base delay of the exponential retry backoff (default 5000)
  retryMaxDelayMs: number    // ceiling the backoff doubles up to (default 300000)
  timeoutMs: number          // wall-clock bound of one attempt (default 30000)
  pollIntervalMs: number     // scheduler tick, minimum 100 (default 1000)
  persist: boolean           // keep the queue in facilis_jobs (default true)
  retentionDays: number      // delete finished rows older than this; 0 = off (default 30)
  retentionMaxRows: number   // newest N finished rows per table; 0 = off (default 1000)
  retentionSweepMs: number   // retention sweep interval, minimum 1000 (default 3600000)
}

type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled"

type JobJson = null | boolean | number | string | JobJson[] | { [key: string]: JobJson }

interface JobRunContext<Input> {
  jobId: string              // the id enqueue returned
  name: string
  attempt: number            // 1-based attempt number of this instance
  data: Input                // the parsed input
  signal: AbortSignal        // aborted on cancellation, timeout or shutdown
  db: PolicyScopedDatabase   // elevated transaction: the transaction's identity GUCs are the jobs account
}

interface JobDefinition<Input = unknown, Output = unknown> {
  name: string               // enqueue key, unique across the registry
  input: z.ZodType<Input>    // parsed at enqueue and before every attempt
  output: z.ZodType<Output>  // parsed before the result is persisted
  dbTables: readonly string[] // REQUIRED: tables and views reached via ctx.db; [] = none (D-162)
  rawSql?: boolean           // explicit db.execute exception; default false (D-162)
  maxAttempts?: number       // per-job override of jobs.maxAttempts
  timeoutMs?: number         // per-job override of jobs.timeoutMs
  run: (ctx: JobRunContext<Input>) => Promise<Output> | Output
}

function defineJob<Input, Output>(
  definition: JobDefinition<Input, Output>
): JobDefinition<Input, Output>
function isJobDefinition(value: unknown): value is JobDefinition
function serializeJobData(value: unknown, code: JobErrorCode): JobJson

class JobError extends Error {
  code:
    | "job_unknown"
    | "job_invalid_input"
    | "job_invalid_output"
    | "job_invalid_schedule"
    | "job_unavailable"
}

interface JobRecord {
  id: string
  name: string
  status: JobStatus
  input: JobJson
  output: JobJson | null     // only for "succeeded"
  error: string | null       // last failure message (server-only, truncated)
  attempts: number
  maxAttempts: number
  timeoutMs: number
  runAt: string              // ISO-8601
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

interface JobListOptions {
  status?: JobStatus | readonly JobStatus[]
  name?: string
  limit?: number             // default 50, capped at 200
}

interface JobQueueStats {
  queued: number
  running: number
  succeeded: number
  failed: number
  cancelled: number
  maxConcurrent: number
}

interface EnqueueJobOptions {
  runAt?: string | Date      // absolute instant; exclusive with delayMs
  delayMs?: number           // relative delay in milliseconds
}

interface JobsApi {
  enqueue(name: string, data: unknown, options?: EnqueueJobOptions): Promise<{ id: string }>
  get(id: string): Promise<JobRecord | null>
  list(options?: JobListOptions): Promise<JobRecord[]>
  queue(): Promise<JobRecord[]>    // status "queued", runAt ascending
  running(): Promise<JobRecord[]>  // status "running"
  cancel(id: string): Promise<boolean>
  stats(): Promise<JobQueueStats>
  bindScope?(scope: PolicyScopedDatabase): JobsApi  // framework plumbing, see below
}
```

`defineJob` validates the authored definition at module load (name pattern, Zod schemas, positive
integer overrides, and the required `dbTables` array plus the boolean `rawSql`);
`isJobDefinition` is the structural guard the registry uses on a scanned module and requires
`dbTables` too. Both the input and the result cross a JSON round-trip (`serializeJobData`): what the queue
stores is exactly what the job receives and what `get`/`list` return. `JobsApi` is on the
authorized-handler context (`ctx.jobs`, §7.4) and on the request event's
`context.facilis.jobs`; it has no HTTP surface of its own. A route always has `ctx.jobs`: if the
runtime failed to boot (the `jobs_boot_failed` boot warning) the context middleware omits
`facilis.jobs` and the handler receives an unavailable API whose every call rejects with
`JobError("job_unavailable")` — a route that never touches jobs keeps serving, and a route that
calls the API handles the coded failure instead of a framework-wide 500. The unavailable
implementation itself is internal; only the code is public through `JobError`. The route wrapper
binds `ctx.jobs` to the request's policy-scoped transaction (`bindScope`, framework plumbing):
PGlite is a single connection, so a queue call that opened its own transaction would deadlock the
request waiting for it. A job attempt is the opposite case — it runs outside a request and opens
its own transaction. Every attempt runs through `runAsServiceAccount` with actor
`system:job:<name>`, impersonating the `jobs` account, and the definition's `dbTables`/`rawSql`, so
the job body always sees an elevated transaction **guarded** by its declaration (§8.4.5, §8.4.6). A declaration
violation is terminal: the attempt fails with the stable code and is not retried.

### 7.10 Workflow and Manual-Task API

The workflow contract (D-135; design reference [`WORKFLOWS.md`](./WORKFLOWS.md)). A workflow is a
named, ordered chain of steps advanced by a runtime tick; a step is a job instance or a manual
approval. The chain is rows (`facilis_workflows`), never a suspended job body: a job body holds
its transaction on the single PGlite connection and cannot wait (§5.6). The API is server-only;
the framework owns no HTTP endpoint — the app writes its task inbox/decide and workflow start
routes.

```typescript
interface FacilisWorkflowsConfig {
  tickIntervalMs: number           // runner tick, minimum 100 (default 1000)
  persist: boolean                 // keep runs in facilis_workflows (default true)
  defaultTaskTtlMs: number | null  // default approval expiry; null = none (default null)
}

type WorkflowStatus = "running" | "waiting" | "succeeded" | "failed" | "cancelled"
type WorkflowStepKind = "job" | "approval"

interface WorkflowResolveContext<Input> {
  input: Input                        // the serialized start input
  steps: readonly (JobJson | null)[]  // outputs of completed steps; approvals are null
}

interface WorkflowJobStep<Input = unknown> {
  job: string
  input?: (context: WorkflowResolveContext<Input>) => unknown // absent = the chain input
}

interface WorkflowApprovalStep<Input = unknown> {
  approval: {
    titleKey: string   // flat i18n key, rendered with t(titleKey, params)
    params?: (context: WorkflowResolveContext<Input>) => Record<string, string | number>
    ttlMs?: number     // overrides workflows.defaultTaskTtlMs
    permission?: string // assignment: the permission a decider needs on the task
    onReject?: { step: number } // a forward jump on rejection; absent = the run fails
  }
}

type WorkflowStep<Input = unknown> = WorkflowJobStep<Input> | WorkflowApprovalStep<Input>

interface WorkflowDefinition<Input = unknown, Output = unknown> {
  name: string                       // start key, unique across the registry
  input: z.ZodType<Input>            // validated at start, stored serialized
  output?: z.ZodType<Output>         // validated before the run is "succeeded"
  steps: readonly WorkflowStep<Input>[]
}

function defineWorkflow<Input, Output>(
  definition: WorkflowDefinition<Input, Output>
): WorkflowDefinition<Input, Output>
function isWorkflowDefinition(value: unknown): value is WorkflowDefinition

interface WorkflowProgressEntry {
  index: number
  kind: WorkflowStepKind
  jobId?: string
  taskId?: string
  output?: JobJson                    // job steps only
  decision?: "approve" | "reject"     // approval steps only
}

interface WorkflowRecord {
  id: string
  name: string
  status: WorkflowStatus
  input: JobJson
  progress: readonly WorkflowProgressEntry[]
  currentStep: number                 // equals steps.length once succeeded
  currentJobId: string | null
  waitingTaskId: string | null
  attempts: number
  output: JobJson | null
  error: string | null                // coded failure kind plus message (server-only)
  startedAt: string
  finishedAt: string | null
  createdAt: string
}

interface WorkflowListOptions {
  status?: WorkflowStatus | readonly WorkflowStatus[]
  name?: string
  limit?: number                      // default 50, capped at 200
}

interface WorkflowsApi {
  start(name: string, input: unknown): Promise<{ id: string }>
  get(id: string): Promise<WorkflowRecord | null>
  list(options?: WorkflowListOptions): Promise<WorkflowRecord[]>
  cancel(id: string): Promise<boolean>
  bindScope?(scope: PolicyScopedDatabase): WorkflowsApi
}

type TaskStatus = "pending" | "decided" | "expired" | "cancelled"
type TaskKind = "approval"
type TaskDecision = "approve" | "reject"

interface RequestTaskInput {
  titleKey: string
  titleParams?: Readonly<Record<string, string | number>>
  payload?: unknown                   // opaque JSON shown to the decider
  expiresAt?: string | Date
  assignedPermission?: string         // app-enforced assignment
}

interface TaskDecisionInput { kind: TaskDecision; comment?: string }

interface TaskListOptions {
  status?: TaskStatus | readonly TaskStatus[]
  workflowId?: string
  assignedPermission?: string
  limit?: number                      // default 50, capped at 200
}

interface TaskRecord {
  id: string
  workflowId: string | null           // set for a workflow step; null standalone
  stepIndex: number | null
  kind: TaskKind
  status: TaskStatus
  decision: TaskDecision | null
  titleKey: string
  titleParams: TaskJson
  payload: TaskJson | null
  requestedBy: string | null
  assignedPermission: string | null
  expiresAt: string | null
  decidedBy: string | null
  decidedAt: string | null
  comment: string | null
  createdAt: string
}

interface TasksApi {
  request(input: RequestTaskInput): Promise<TaskRecord>
  get(id: string): Promise<TaskRecord | null>
  list(options?: TaskListOptions): Promise<TaskRecord[]>
  decide(id: string, decision: TaskDecisionInput): Promise<TaskRecord>
  cancel(id: string): Promise<boolean>
  bindScope?(scope: PolicyScopedDatabase, context: TaskActorContext): TasksApi
}
```

Semantics: `start` validates the name and input against the definition, serializes the input,
stores a plan snapshot of each step's kind and name, inserts the running row and wakes the tick; a
definition edited mid-run is detected against that snapshot (`workflow_definition_changed`). The
tick advances one row per compare-and-set: `waiting` resumes on the task's decision (`approve`
continues, `reject` fails with `workflow_task_rejected` or jumps forward to `onReject.step`),
`running` with a step job waits for it and validates its output (`workflow_step_failed`,
`workflow_invalid_output`), and a running row with no job dispatches the current step. `cancel`
stops the in-flight job and pending task, then settles the row. A decided or expired task never
reopens; `failed`/`succeeded`/`cancelled` are terminal. Approval assignment is stored as
`assignedPermission` and filtered by `ctx.tasks.list`; enforcement is in the app route because
permissions live in the session. A workflow declares no `dbTables`: its table surface is derived
from the `dbTables` of the jobs its steps reference (approval steps contribute nothing,
D-162/§8.4.6). Both tables are tenant-scoped, RLS-policied framework tables
(`facilis_workflows`, `facilis_tasks`), DDL-owned by a migration like `facilis_jobs`. Error
codes: `workflow_unknown`, `workflow_invalid_input`, `workflow_invalid_output`,
`workflow_unavailable`, `workflow_definition_changed`, `workflow_step_failed`,
`workflow_task_rejected`, `workflow_task_expired`, `workflow_task_cancelled`,
`workflow_interrupted`; tasks: `task_not_found`, `task_already_decided`, `task_expired`,
`task_invalid_input`, `task_unavailable`.

**Retention and retry backoff (D-20261211).** The framework keeps the tables it ships bounded: a
retention sweep (`jobs.retentionDays` / `jobs.retentionMaxRows`, run once at start and then per
`jobs.retentionSweepMs`) deletes finished rows only — `succeeded`/`failed`/`cancelled` jobs and
workflows by `finishedAt`, `decided`/`expired`/`cancelled` tasks by `createdAt` — and keeps the
newest N terminal rows per table, so a `queued`/`running`/`waiting`/`pending` row is never
deleted. `0` in either dimension disables it (both `0`, no sweep) and a failing sweep is a
`jobs_runtime_error` warning, never a boot failure. Job retries use exponential backoff with
equal jitter: the ceiling is `min(jobs.retryMaxDelayMs, jobs.retryDelayMs * 2 ** (attempts - 1))`,
the delay is half of that ceiling plus a random half, floored at 1 ms. Neither addition creates a
surface: the queue, the workflows and the tasks stay server-only, and the framework deliberately
registers no HTTP job inspection endpoint.

---

## 8. Security Model

### 8.1 Defense-in-Depth Layers

| Layer | Enforces | Where |
|---|---|---|
| **1. Auth middleware** | Who is the user | Nitro global → `event.context.user` |
| **2. Route RBAC** | Can this role call this endpoint | `defineAuthorizedHandler({ permission })` |
| **3. RLS** | Which rows are visible | Postgres policies, evaluated against `current_setting('app.*')` |
| **4. App scoping** | Developer forgot a WHERE | `drizzle-policy` wrapper |
| **5. Input validation** | Malformed/injected input | Zod schemas via `nitro-openapi-schemas` |

### 8.2 Route RBAC Pattern

`defineAuthorizedHandler` is the **only** documented way to create a route. It enforces:

- `permission` check (403 before body validation)
- request-origin gate on unsafe methods (403 when cross-site; D-141)
- strict media type on body/form routes (415 `unsupported_media_type`; D-141)
- `crossSite: true` with a permission is exposed and Bearer-authenticated (D-142); a protocol endpoint may set `originCheck: "skip"` (SAML ACS only)
- body byte caps before parsing (D-153): JSON 1 MiB, multipart `storage.maxUploadBytes + 1 MiB` (1 MiB fallback); `content-length` pre-check plus a streamed counter, over the cap → `413 payload_too_large`
- optional per-route fixed window (`rateLimit`) keyed by the middleware's client address and the route path, evaluated before permissions and body parsing → `429 too_many_requests` with `retry-after` (D-152); a deployment that resolved no client address skips it rather than sharing one window
- Input validation against Zod schemas (400 on failure)
- `ctx.db` is the policy-wrapped client (never raw)
- `dbTables` required (compile-time enforcement)
- OpenAPI generated with `x-permission` and `x-db-tables`

The single framework exception to this pattern is the **public infrastructure ingestion** route
class (§8.8, D-203): a browser holds no session, so the class replaces the permission gate with
origin, rate-limit and schema gates. It is emitted by the framework and is never authorable by a
project or by an AI patch.

A project may declare its own exception with `defineRawRoute` (§8.9, D-226) when a protocol
cannot be modelled by the wrapper (a signed webhook, a streaming body, a vendor callback). The
route then skips Zod and may skip the session only with `auth: "none"` plus a non-empty reason;
the origin/CSRF gate, the rate limit and request logging still run, and the route must be exported
as `declared` surface. A route that is neither the wrapper nor a declared raw route is
`undeclared`: it is not mounted and answers 404.

**Prerendering consumes this contract, never weakens it (D-202).** A page is prerender-eligible
only when every API it calls is `permission: []` (a public route, D-116) and no
session-dependent guard wraps it; the prerender pass runs with no identity, and a 401/403
fails the build instead of emitting a page. `permission: []` semantics are unchanged.

### 8.3 RLS Declaration and Rendering

RLS is **declared in `db/schema.ts`** with `.enableRLS()` and a `@facilis.dev/db` policy helper
(`rlsForTable`, or `tenantIsolationPolicy`/`ownerIsolationPolicy`/`rolePolicy`). The release
generator renders the declared policies into the artifact; there is no migration plugin and no
implicit DDL (D-158). `config.db.tenantColumns`/`ownerColumns` are the columns the analyzer treats
as a table's scoping columns, and the schema ships the matching policy in the same change (rule 10):

```sql
ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON <t>
  USING (<scope_column> = current_setting('app.<scope_column>')::uuid);
```

Declare the tenant column with `tenantColumn()` from `@facilis.dev/db`: it is the same `uuid`, with
the `DEFAULT` that reads the policy-scope GUC, so inserts never name the tenant (D-040).

### 8.4 Role Definition & Assignment

Three phases, three actors.

#### 8.4.1 Phase 1 — Definition (developer, code, committed)

Roles and permissions are **declared in `facilis.config.ts`**. They are code: reviewable, diffable, versionable.

```typescript
// facilis.config.ts
import { defineConfig } from "@facilis.dev/core"

export default defineConfig({
  auth: {
    permissions: [
      "todos:read",
      "todos:write",
      "users:read",
      "users:manage",
      "admin:*",
    ],

    roles: {
      admin:   ["*"],                                  // wildcard: all permissions
      manager: ["todos:read", "todos:write", "users:read"],
      user:    ["todos:read", "todos:write"],
      viewer:  ["todos:read"],
    },

    defaultRole: "user",
    sessionDurationMs: 1000 * 60 * 60 * 24 * 7,
  },
})
```

**Rules:**

- Every permission listed in a role **must** exist in `permissions[]`. Otherwise `defineConfig` throws at boot.
- `"*"` is a wildcard: the role has every permission.
- `defaultRole` must be one of the keys in `roles`.
- Roles and permissions are **stable identifiers** — renaming a role requires a seed update, rendered at release time (see §8.4.2).

#### 8.4.2 Phase 2 — Bootstrap (framework, release artifact, one-time)

`@facilis.dev/auth` declares the tables; the release generator renders their DDL from the declared
schema **and** the role seed from the config into the tag's artifact. In order, it carries:

```sql
-- Rendered from db/schema.ts + facilis.config.ts

CREATE TABLE roles (name text PRIMARY KEY);
CREATE TABLE role_permissions (
  role text REFERENCES roles(name),
  permission text NOT NULL,
  PRIMARY KEY (role, permission)
);
CREATE TABLE user_roles (
  user_id uuid REFERENCES users(id),
  role text REFERENCES roles(name),
  assigned_by uuid,
  assigned_at timestamptz DEFAULT now(),
  PRIMARY KEY (user_id, role)
);

-- App-scoped (D-136): sessions and user_roles have no tenant column; each policy inherits the
-- parent user's visibility, and RLS is what grants facilis_app access to the table.
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY sessions_user_access ON sessions FOR ALL
  USING (exists (select 1 from users u where u.id = sessions.user_id))
  WITH CHECK (exists (select 1 from users u where u.id = sessions.user_id));
CREATE POLICY user_roles_user_access ON user_roles FOR ALL
  USING (exists (select 1 from users u where u.id = user_roles.user_id))
  WITH CHECK (exists (select 1 from users u where u.id = user_roles.user_id));
-- roles and role_permissions stay system-only: no RLS, no grant for facilis_app (D-136).

-- Seed from config.auth.roles
INSERT INTO roles (name) VALUES ('admin'), ('manager'), ('user'), ('viewer');

INSERT INTO role_permissions (role, permission) VALUES
  ('admin', '*'),
  ('manager', 'todos:read'),
  ('manager', 'todos:write'),
  ('manager', 'users:read'),
  ('user', 'todos:read'),
  ('user', 'todos:write'),
  ('viewer', 'todos:read');

-- Service accounts (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role):
-- the framework's own identities are users, seeded like roles. The emails come from
-- auth.serviceAccounts, the tenant from the deployment's tenantId (the single-tenant fallback
-- when unset, O-003), and the id from the column default; every statement is idempotent, so a
-- re-applied artifact changes nothing.
INSERT INTO users (email, is_service, tenant_id)
  VALUES ('system@<deployment>', true, '<deployment tenant>'),
         ('jobs@<deployment>', true, '<deployment tenant>')
  ON CONFLICT DO NOTHING;

INSERT INTO user_roles (user_id, role)
  SELECT u.id, 'admin' FROM users u
  WHERE u.email IN ('system@<deployment>', 'jobs@<deployment>')
  ON CONFLICT DO NOTHING;
```

**Key invariant:** `role_permissions` is a **projection** of `facilis.config.ts`. It is written **only** by the release artifact's seed statements (D-158), applied by the release environment/operator (D-204).

**Deploy.** The framework ships no deploy applier: D-204 withdraws the unimplemented D-159
CLI/ledger surface. The release pipeline generates the immutable artifact keyed by tag (D-158),
and applying it to a production database is the release environment's/operator's job — including
the seed statements it carries and the `ensureAppRole` provisioning function the framework ships. In the IDE the only schema path is the dev-boot reconcile of the live PGlite
to the declared schema (D-193/D-201). drizzle-kit is not a deploy step nor a runtime dependency.

#### 8.4.3 Phase 3 — Assignment (admin, runtime, data)

**Bootstrap of the first admin** — via env vars: the email names the account, the token is the
credential. Both are required (D-150):

```bash
# .env (never committed)
FACILIS_INITIAL_ADMIN=founder@azienda.it
FACILIS_INITIAL_ADMIN_TOKEN=<one-time secret, e.g. openssl rand -base64 32>
```

`@facilis.dev/auth` promotes only when ALL of these hold: `FACILIS_INITIAL_ADMIN` is set, a
non-empty `FACILIS_INITIAL_ADMIN_TOKEN` is set, the registration presents that token (constant-time
comparison over SHA-256 digests), the canonical `lower(email)` equals the configured address, and no
`admin` role exists yet. The registration route's response is generic (`{ accepted: true }`) and
never reveals whether the caller was promoted; the audit records the resulting role, never the token
or the email. A missing token fails closed, and the promotion is one-time: keeping the variable
configured after bootstrap does not allow a second promotion.

```typescript
// server/routes/api/auth/register.post.ts (blueprint, abbreviated)
const promoted = await registerInitialAdmin(systemDb, user.id, body.bootstrapToken)
```

**Subsequent assignments** — via admin UI or API:

```typescript
// server/routes/api/users/[id]/roles.post.ts
export default defineAuthorizedHandler(
  {
    permission: "users:manage",
    body: z.object({ role: z.string() }),
    params: z.object({ id: z.string().uuid() }),
    dbTables: ["user_roles"],
  },
  async (event, { body, params, auth, db }) => {
    await db.insert(userRoles).values({
      userId: params.id,
      role: body.role,
      assignedBy: auth.userId,
    })
    return { ok: true }
  },
)
```

#### 8.4.4 Runtime Flow

```
1. Session middleware reads `Authorization: Bearer <token>` first, else the session cookie
   → bearer: validateApiToken → the client's service user + the client's fixed role (`via: "bearer"`)
   → cookie: loads user from `users` → assigned roles from `user_roles` (`via: "session"`)

2. expandRoles(roles, config.auth.roles) → permission set
   (pure function, reads config — no DB query)

3. event.context.auth = { userId, roles, permissions, via }   // no tenant: it is the deployment's

4. defineAuthorizedHandler checks `permission` against perms
   → 403 if missing, before handler runs

5. policyContext.run({ tenantId: deploymentTenant, userId, roles }, ...)
   → SET LOCAL app.user_id    = '<uuid>'
   → SET LOCAL app.tenant_id  = '<uuid>'
   → SET LOCAL app.roles      = '["manager"]'
   → SET LOCAL app.permissions = '["todos:read"]'   // permission views (D-098)

6. Handler runs. RLS evaluates policies on every query.
```

**Email verification (D-156).** With `auth.verification.enabled`, a password account starts with
`email_verified_at = NULL` and the blueprint login answers `403 email_unverified` after the
password check (never before: the response must not be an existence oracle). The single-use link
`GET /api/auth/verify-email?token=…` consumes the hashed row inside the audited `system:auth`
elevation and redirects to `successRedirect?verified=1` or `failureRedirect?verify_error=invalid_token`.
Delivery is environment-owned: the project posts `{ to, subject, text }` to
`FACILIS_EMAIL_WEBHOOK_URL` (optional `FACILIS_EMAIL_WEBHOOK_TOKEN`, sent as a Bearer) or, in
`development`/`test` only, verifies immediately without a mailbox so the demo and the IDE smoke
run need no account. An unverified registration cannot start a session; an SSO login with the
verified IdP address claims it and clears the placeholder password (SEC-02). With
`auth.verification.enabled` false the claim would reset a password its owner may still use, so the
link is refused with `sso_email_conflict` instead.

The tenant in step 5 is the deployment's (`FACILIS_TENANT_ID`, or the framework constant),
never the session's: `AuthContext` carries no tenant, and a session whose user row names another
tenant is refused (D-040). The same value is the default of every tenant column, so an insert
never names it either.

**Why expand permissions from config, not from `role_permissions` table?** Because the config is the source of truth. Querying `role_permissions` on every request would (a) add a DB roundtrip, (b) create a second source of truth that could drift.

#### 8.4.5 RLS Policies with App Roles

**Only app roles.** No Postgres `CREATE ROLE` / `SET ROLE` / `TO manager_role`. All policies read `current_setting('app.roles')::jsonb`.

**One framework exception: audited sudo
(D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role).** A request may need a
server-side operation that the user's permissions/RLS must not allow directly.
The elevation is not a role switch: the runtime has one connection identity, `facilis_app`
(§8.4.6), and `ctx.sudo` **impersonates a service account** — a `users` row with `is_service = true`
and ordinary rows in `user_roles`. Inside a SAVEPOINT of the request transaction it points the
identity GUCs at that account (`app.user_id`, `app.roles`, `app.sudo_id`), runs the callback and
restores them in a `finally`; RLS then evaluates exactly as it would for any user with those roles,
so the elevated power is what the policies reading `app.roles` grant and nothing more, and a
system-only table stays unreachable (it has no grant for `facilis_app`, and impersonation adds
none). The audit entry is appended **before** the switch (fail closed): if the sink is unwritable
the escalation is refused. `tables` must be a non-empty subset of the route's `dbTables`, and
nesting is rejected. With a session the call takes `{ operation, reason, tables }` and impersonates
the deployment's `system` account, recording the caller as the actor (passing `actor` is an error);
a public/bootstrap route with no session (registration, email verification, the SSO/SAML
callbacks, TOTP verification) takes the same call plus `actor`, the label its entry records, and
omitting it fails closed with `sudo_requires_actor` before the audit is written. The impersonated
account is a deployment constant either way: a request never names it. There is no second API: `ctx.system` is gone,
because two names for one audited operation split every call site, analyzer fact and paragraph of
documentation in two. Background jobs use the db-level counterpart `runAsServiceAccount` (D-107):
it opens its own transaction instead of joining a request, records `system:job:<name>` as the
actor, impersonates the `jobs` account, and guards the elevated client with the job's required
`dbTables` (possibly `[]`, D-162), whether `db.execute` is allowed by `rawSql`, and the observed
relations; `ctx.sudo` still requires a non-empty subset of the route's `dbTables`. The trail is a
dedicated append-only log, never a database table, so it survives the rollback it describes; the
default sink is one JSON line on stdout (`facilis:sudo …`), replaceable by the deploy (O-014).
Entries carry the actor (`user:<id>` or the passed `system:<purpose>`), the impersonated
`serviceUserId`, the effective `roles` the block had, the caller's own `actorRoles` when there is a
session, the session hash (never the raw cookie), tenant, route/method, the route's permission,
operation, reason, tables, request id and outcome.

**Authentication reads are a definer surface, not an elevation
(D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation, #340).** The elevation
above is for operations whose *authority* the caller lacks; it is not how the framework learns
who the caller is. A request has no identity until its session cookie or Bearer token has been
resolved, and the `users` policy requires `app.user_id` (§8.4.6), so those reads are two narrowly
scoped `SECURITY DEFINER` functions instead: `public.facilis_session_identity(p_hash)` and
`public.facilis_token_identity(p_hash)` take the credential hash and return exactly the identity
row it names — user, tenant, roles, expiry, `is_service` — never a table and never a listing.
They are `STABLE`, have a closed `search_path` (`pg_catalog, pg_temp`), name every relation
fully, and `PUBLIC` holds no EXECUTE (only `facilis_app` does). The session middleware uses them
and then builds the normal request scope, including the explicit tenant comparison the definer
read cannot make; no audit entry is written per request, because nothing is escalated.
Everything that reads an auth table before an identity exists is either that surface or an
explicit audited elevation: the password login and the registration duplicate check use
`ctx.sudo({ actor: "system:auth", ... })`, the session creation after login, the TOTP/passkey
second step and the SSO callback take their own narrow elevation, and the boot service-account
resolution uses the same definer surface. Rejected alternatives: audited sudo per request (it
floods the trail with infrastructure entries), a `sudo` GUC flag checked by the policies
(fail-open), and a tenant column on `sessions` (it still does not answer "who is this").

**The request DB is bounded; escalation is explicit.** `defineAuthorizedHandler` opens the
transaction as `facilis_app` with the session GUCs (RLS is the row boundary) and hands the
handler a `FacilisHandlerEvent` that does **not** carry the root client (`context.facilis` has
only `defaultTenantId`). `ctx.db` is therefore the only default DB surface; any operation the
caller's own roles must not allow goes through `ctx.sudo`. Code that tries the raw client
(`event.context.facilis.db`, or importing `createDb`) does not type-check in a handler and is
reported by the analyzer as `route-direct-db` (warning, "not recommended").

**Example — documents where admins see all, others see their own:**

```typescript
// documents.ts (your schema)
import { pgTable, pgPolicy, uuid, text, sql } from "@facilis.dev/db/pg-core"
import { tenantColumn } from "@facilis.dev/db"

export const documents = pgTable("documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  ownerId: uuid("owner_id").notNull(),
  tenantId: tenantColumn(),
}, () => [
  pgPolicy("documents_tenant_isolation", {
    as: "restrictive",
    for: "all",
    using: sql`tenant_id = current_setting('app.tenant_id')::uuid`,
    withCheck: sql`tenant_id = current_setting('app.tenant_id')::uuid`,
  }),
  pgPolicy("documents_read", {
    for: "select",
    using: sql`
      nullif(current_setting('app.roles', true), '')::jsonb ? 'admin'
      OR owner_id = current_setting('app.user_id')::uuid
    `,
  }),
])
```

`tenantColumn()` is the tenant `uuid` column with `DEFAULT nullif(current_setting('app.tenant_id',
true), '')::uuid`: the database fills it from the same GUC the policy reads, so an insert never
names the tenant and cannot name a different one (D-040).

**Why `AS RESTRICTIVE` and `nullif`?** Postgres ORs multiple *permissive* policies for the same command, so a permissive tenant policy would not constrain the admin clause — admins would see other tenants; `packages/db/src/rls.ts` emits the form that fixes it. Tenant isolation must be `AS RESTRICTIVE` (AND-ed) so it always applies. The `nullif(..., '')` guard covers the GUC lifecycle: after `RESET app.roles` the setting is `''`, and `''::jsonb` raises `invalid input syntax for type json`. PGlite connects as a superuser and bypasses RLS even with `FORCE`, so tests must `SET ROLE` to a non-superuser (verified in Phase 0; `packages/db/src/rls.test.ts` keeps that regression).

**Result:**

| Caller | Roles | Behaviour |
|---|---|---|
| `admin` (tenant T) | `["admin"]` | Sees all documents in tenant T |
| `manager` (tenant T, owns 3 docs) | `["manager"]` | Sees only their 3 docs in tenant T |
| `user` (tenant T) | `["user"]` | Same as manager — owner-only |
| `admin` (tenant U) | `["admin"]` | Sees all documents in tenant U (not T) |

#### 8.4.6 Table access classes: RLS-scoped or system-only

Every table in the `public` schema is exactly one of two classes (D-136):

| Class | RLS | `facilis_app` | Reachable from |
|---|---|---|---|
| **App-scoped** | enabled, with its policies | `SELECT/INSERT/UPDATE/DELETE` | routes through `ctx.db`, filtered by the policies |
| **System-only** | off | no table privilege at all | the owner connection, outside the runtime: boot, release-artifact application, the dev console — never a request, an elevation included |

RLS is the grant boundary, not optional hardening. A table without RLS is **not** open to everyone
and **not** denied to everyone — it is unreachable for the request identity, and that is exactly
what makes it system-only. There is no runtime escape: the elevation impersonates a user inside the
same grant set, so it reaches exactly what that user's roles reach (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role). A
project that needs runtime writes declares the table app-scoped with a policy, not system-only.

**Enforcement.** `ensureAppRole(db)` ships as a provisioning function: the release environment
runs it after applying the artifacts, and dev boot runs it after the PGlite reconcile
([POSTGRES.md](./POSTGRES.md) §4). It reconciles
privileges with the live catalog: it first clears
every table-class privilege (so an older cluster's blanket grant cannot survive on partition
children, materialized or foreign tables), then re-grants only the RLS tables — the catalog's
`pg_class.relrowsecurity` decides, so a table keeps DML only while RLS is enabled and every other
table is `REVOKE`d from `facilis_app` and `PUBLIC`. No table default privilege is installed, so a
table an artifact creates stays closed until its RLS is on and the function runs again — the first
query fails closed with `permission denied`. Sequences remain granted (USAGE cannot read or write
a table). `ensureIdentityFunctions(db)` is the second provisioning function: it creates or
replaces the authentication definer surface (§8.4.5), revokes `PUBLIC` and grants `facilis_app`;
it runs after `ensureAppRole` and the schema reconcile, in dev boot and as the operator's step
(POSTGRES §4). The role is `NOSUPERUSER NOBYPASSRLS` and stays `NOINHERIT`, so a future `GRANT
other_role TO facilis_app` cannot silently widen the runtime — there is no second role to inherit
from today.

**Route declarations (D-157).** The route-level counterpart is `dbTables`: a route declares every table or
view it reaches through `ctx.db`/`ctx.sudo`, the analyzer/validator check the declaration
against the code, and the runtime guard refuses an undeclared relation before the query (fail-closed). A
system-only table is not reachable from a route at all, so declaring one in `dbTables` is the
analyzer's `route-system-table` warning (D-137), and the elevation's own `tables` are checked
against what the callback observed.

**Job declarations (D-162).** Jobs extend the same declaration to the elevated client their
`run(ctx)` receives: `defineJob` requires `dbTables` (tables and views by SQL name, `[]` = no
relation) and accepts `rawSql: true` for `db.execute`. `runAsServiceAccount` wraps that client in the same
`guardDatabase`, so an undeclared relation fails closed with `table_not_declared` and raw SQL
without the flag with `raw_sql_not_allowed`. A violation is terminal (the attempt is not retried) and
the job error stores the canonical code; the audit entries record the declared set and, on
`succeeded`, the observed relations (`observedTables`). The analyzer's job pass follows
project-local helper calls in the `run` body and reports `job-definition`/`job-definition-static`
(warnings), `job-table-undeclared`/`job-table-unresolved`/`job-raw-sql` (errors) and
`job-table-unused` (warning); `jobs-gate.test.ts` runs it over `examples/` (D-154 pattern) and
validator rule 19 `job-table-declared` covers patches. A workflow declares no tables: its surface is
derived from the `dbTables` of the jobs its job steps reference (approval steps contribute
nothing); a referenced job with no definition is a `workflow-job-unknown` warning and an
unreadable job declaration makes the derived surface explicitly unknown (§7.10). Jobs are
deliberately not project-graph nodes yet.

**Framework tables.** `users`, `sessions`, `user_roles`, `auth_identities`, `auth_sso_states`,
`api_clients`, `api_tokens`, `facilis_files`, `facilis_jobs` and the generated link tables are
app-scoped. `sessions`, `user_roles`, `api_clients` and `api_tokens` have no tenant column of
their own: their policy is an `EXISTS` over `users` (the D-053 inheritance pattern), so they are
visible exactly when their parent user is — for an API client, its `users.is_service` service
account (D-142). `users` requires both halves: the deployment tenant in `app.tenant_id` and a
resolved identity in `app.user_id` (`users_tenant_access`), so an anonymous request reaches zero
users and a read that happens before the identity exists goes through the definer surface
(§8.4.5, D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation). `roles` and
`role_permissions` are system-only: the release artifact's seed writes them, and permissions reach the app
from `facilis.config.ts` through `expandRoles`, never from the table.

**Explicit class declaration (D-211).** A project table declares its class in `db/**`:
RLS-scoped is `.enableRLS()` plus a policy set; system-only is a `// system-only` comment
(optionally `: reason`) on the line immediately above the declaration. The marker is a static
declaration of intent, never a grant: `ensureAppRole` still classifies by the catalog alone,
so a marked table stays unreachable from `ctx.db`. The analyzer reports `table-class-declared`
(error) on a project table with neither class and `table-rls-no-policies` (warning) on RLS with
zero policies; an unreadable marker (a parser that exposes no comments) downgrades the finding
to a warning. Framework re-exports are exempt — they ship their own class.
`schema-gate.test.ts` gates the examples (D-154 pattern) and validator rule 20
`table-class-declared` covers patches (§9.3).

**Graph, analyzer and drift.** The project graph labels a table without RLS **system-only**, in a
neutral colour — it is a class, not a warning — and the Data Explorer's live badge uses the same
label. It does not announce RLS on app-scoped tables — RLS is the default class — so only the
system-only exception is named (D-174). The table card names the table's permissive policies — the
grants that let `facilis_app` read or write — up to two plus an overflow, and keeps the restrictive
tenant gate and the tenant scope in the inspector's policy list, grants first (D-177). The analyzer
warns `route-system-table` when a route
declares a system-only table in
`dbTables` (or as the table side of `dbColumns`) outside the elevation whose `tables` name it
(D-137). The drift `rls_disabled` is reported only for a scoped table (a system-only table is a
classification, not a defect).

### 8.5 Dev-Endpoint Guards

| Endpoint | Guard |
|---|---|
| `/__facilis/dev/schema` | 404 in prod |
| `/__facilis/dev/query` | 404 in prod, read-only SQL prefix check |
| `/__facilis/dev/view` | 404 in prod, view name/read-only validation, view permission must exist in `facilis.config.ts` |
| `/__facilis/health` | 404 in prod |
| `/__facilis/dev/egress/<target-id>/…` | 404 unless the IDE deployment's `network.egress` enables the bridge and lists the target id; exact-origin, method and header allowlists; never in a production build (D-229) |

Production telemetry ingestion (§8.8, D-203) and the production liveness probe (§6.11,
D-20261218-framework-probe-and-openapi-path) are deliberately **not** in this table: they are
production surfaces, so their guard is the inverse — telemetry is `404` in every
non-production environment and whenever it is disabled; the probe is mounted everywhere but
returns only `{ status: "ok" }`. The dev endpoints above are unchanged.

### 8.6 Application-Level Security Rules

- A GET route is side-effect free: `SameSite=Lax` sends the session cookie on a cross-site
top-level GET navigation, so a state-changing GET is CSRF-able even with the origin gate (which
covers unsafe methods only). The framework-owned SSO GET/ACS pair is the single, protocol-driven
write path; an application route must not add another one (D-141). The analyzer diagnostic
`route-get-side-effect` and AI validator rule 21 enforce this statically over the route's
relation-usage facts (following project-local helper calls); an opaque handler body warns
rather than guessing an error; the pinned exemptions are the SSO GET/ACS write pair (D-120),
the email-verification link GET (D-156) and the framework read-only blueprint GETs (D-212).
- CSRF is structural, not a per-route courtesy (D-141): `defineAuthorizedHandler` rejects an
  unsafe cross-site request (403) before the permission check, and a JSON/form route answers
  `415 unsupported_media_type` for any other media type — so `SameSite=Lax` is defense in depth,
  not the only barrier. `crossSite: true` is an exposure declaration for public routes, never a
  CSRF defense; login/logout/register are covered because they write cookies.
- Service accounts cannot log in (D-142): `users.is_service` marks them — the framework's own
  `system`/`jobs` accounts included — `createSession`
  throws and `validateSession` refuses one, SSO never links/provisions one and the template login
  route rejects it. The framework-owned `POST /api/auth/token` is their only credential path
  (client id + secret → short-lived Bearer, no refresh token); it answers 404 when
  `auth.apiClients.enabled` is false, 401 generically for a wrong/revoked client, and audits
  issuance/failures without the secret or the token. Issuance is rate-limited per client id
  (D-143): over the `auth.apiClients.rateLimit` budget the route answers `429 too_many_requests`
  with `retry-after` before touching the database. The window is in-process, so it resets on
  restart and is not shared across instances; revocation stays per client (the client and every
  token it issued), never per single token.
- Handwritten routes are gated like AI writes (D-213): `routes-gate.test.ts` checks the
  body/form schema parity of invariant 3 and the raw-client ban of invariant 5 over every shipped
  route tree, and oxlint's `no-restricted-imports` rejects a raw database client entrypoint
  outside `@facilis.dev/db` (the `drizzle-orm` operators and `drizzle-orm/pg-core` table
  builders are the schema DSL and stay allowed). The runtime wrapper and the AI rules remain the
  authority; the gate is an early warning, never a replacement.
- Literal raw SQL never writes a seed-only auth table (D-214): `role_permissions`, `roles`,
  `user_roles` and `sessions` are written only by the release seed and the framework's audited
  auth paths. The analyzer records the literal SQL of `db.execute` on
  `ctx.db`/`ctx.sudo` (string, template and `sql` tagged literals) and reports
  `raw-sql-system-write`; AI validator rule 22 `raw-sql-system-table-write` blocks the same
  write for AI patches. Dynamic/interpolated SQL is skipped (the runtime audit remains the
  authority), SELECT via `sudo` is legitimate, and framework seed code is exempt.
- A project route never shadows a framework-owned path (D-215): the framework registers the
  control plane (`/__facilis/**`), the OpenAPI facade (`/_openapi.json`), the SSO namespace
  (`/api/auth/sso/**`), the passkey namespace (`/api/auth/passkey/**`, D-20261206) and the
  token endpoint (`/api/auth/token`) itself in dev and production. The analyzer diagnostic `reserved-route-prefix` and AI validator rule 23 flag a
  project route on one of those paths, and a route file under
  `server/{routes,api}/__facilis/**` fails on its location. The reserved list is pinned from
  `@facilis.dev/nitro`'s route constants and drift-guarded by a test; `/api/files/**` and
  `/api/jobs/**` stay app routes because the framework registers no handler there. Routing
  remains the authority; this is an additive early warning.
- AI patches are **validated** before write (25 rules, §9.3)
- AI never receives PATs or secrets
- Superuser query results are **never** persisted or sent to LLM
- Query console is read-only by construction
- Sudo is the only elevation, and it impersonates a service account inside the one connection
  identity instead of switching Postgres role; every call is audited before the switch and fails
  closed when the audit sink is unavailable (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role). The
  impersonation is a framework exception to §8.4.5, not an app role, and it cannot reach a
  system-only table
- The handler-visible event carries no raw database client: `ctx.db` is policy-scoped and
  escalation is only `ctx.sudo`. The analyzer warns `route-direct-db` when route
  code reaches for the raw client (`facilis.db`, `createDb`), so direct policy-free DB access is
  visibly not a recommended practice
- A permission view is definer and bypasses the base tables' RLS: its SQL and its declared
  permission are the whole surface, and the permission gate is defense-in-depth (a custom GUC is
  settable by any role), not a boundary against deliberately hostile code (D-098)
- `role_permissions` is written **only** by the release artifact's seed statements (D-158/D-204)
- Logging is structural, not a per-route courtesy (D-119): `defineAuthorizedHandler` writes
  exactly one access entry per request, unexpected failures are recorded server-side and never
  returned to the client, and the sudo trail joins the same append-only sink. Logs are JSON
  Lines files in `<project>/.facilis/logs/` (dev) or stdout (production); **no HTTP endpoint
  serves them**, not even a dev-only one
- An audit entry is never filtered by the diagnostic level and audit writes fail closed: if the
  sink is not writable, sudo refuses to escalate (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role). Access/error/app writes are
  best-effort and cannot fail a response
- Single sign-on is framework auth (D-120): providers are declared in `facilis.config.ts` with
  secrets named by env var only; an unverified email never links to or provisions an account;
  `auth_identities` and `auth_sso_states` are written only inside the audited `ctx.sudo`
  elevation (`actor: "system:sso"`); the routes live under the framework-owned
  `/api/auth/sso/**` namespace

### 8.7 Logging & Audit Trail

**Four streams, one pipeline (D-119).**

| Kind | Produced by | Fields (non-exhaustive) |
|---|---|---|
| `access` | `defineAuthorizedHandler`, every exit path | `requestId`, `method`, `path` (pathname only), `status`, `durationMs`, `userId`, `sessionHash`, `tenantId`, optional `ip`/`userAgent` |
| `error` | the wrapper on an unexpected failure | `requestId`, `code`, `name`, `message`, `stack`, `method`, `path` |
| `audit` | sudo (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role), SSO (D-120) and `ctx.log.audit` | `event`, `actor`, `serviceAccount`, `operation`, `outcome`, `errorCode`, `durationMs`, `reason`, `tables`, `roles`, `details` |
| `app` | `ctx.log.debug/info/warn/error` | `message`, `data` (redacted), `requestId` |

**Destination is a deployment concern.** `FACILIS_LOG_SINK` = `auto|stdout|file|both`;
`auto` (default) writes `.facilis/logs/{access,audit,error,app}.jsonl` when
`NODE_ENV` is `development`/`test` and stdout otherwise (D-146). `FACILIS_LOG_DIR` overrides the
directory, `FACILIS_LOG_MAX_BYTES` (10 MiB) / `FACILIS_LOG_KEEP` (5) bound rotation, and
`FACILIS_LOG_LEVEL` overrides `logging.level` from the config. A project cannot redirect the
operator's trail: sinks are env-owned like the database target.

**No HTTP surface.** There is deliberately no log endpoint (not even `/__facilis/dev/logs`):
the files carry request paths, user ids, session hashes, client IPs and stack traces, and the dev
origin allowlist is not a boundary inside the browser VM. The IDE's Logs view reads the files
through the kernel VFS and opens them in the editor (D-119); operators use any text tool.

**Redaction and caps.** Keys matching token/secret/password/cookie/authorization/set-cookie/
api-key/credential/SAML payload/assertion/email/session-id (case-insensitive) are redacted in
`data`/`details`; depth 6, arrays 50, strings 1000 characters, cycles marked. Headers and
request/response bodies are never logged.

**Rotation and tamper evidence.** Before an append would pass the byte cap the active file is
shifted to `.1`, `.2` … and the oldest is dropped after `FACILIS_LOG_KEEP` files. File-written
audit entries carry `seq`, `prevHash` and `hash` (SHA-256 over a stable canonical JSON of
the entry without the hash fields); `verifyAuditChain` verifies a readback. The chain is
tamper-evident within a file, not tamper-proof (no secret key); WORM, HMAC and external sinks
belong to the deploy (O-019). Development log files live under `.facilis/`, which is already
gitignored.

**Audit is fail-closed; the rest is best-effort.** A broken audit destination throws and the
elevation is refused (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role). A broken access/error/app destination is contained (a one-time
`console.error` fallback) and never fails a request.

**Verification.** The core suite pins the access entry on 401/403/400/503/success/throw and the
server-only error entry; `@facilis.dev/nitro`'s logging suite pins env resolution, stream routing,
redaction/caps, level filtering, rotation, chain verification (good/tampered), fail-closed audit,
the request-id middleware and the bootstrap/sudo bridge; the IDE suite pins the log parser and
filters. `docs/LOGS.md` is the operator contract.

### 8.8 Public Infrastructure Ingestion Route Class (D-203)

§8.2 applies to every route a project, an AI patch or a person can author:
`defineAuthorizedHandler` is the only way to create one. The contract admits exactly **one**
framework-owned exception, and it is structural — never authorable.

**The class.** A *public infrastructure ingestion* route is a framework-mounted endpoint that
receives data from a public browser that holds no session. The framework emits it (the same way it
emits the storage download route, §5.10); it is not generated from user DSL, not declared in
`facilis.config.ts`, and cannot be produced by an AI patch. This is a named, framework-only
exception to invariant 1, not a relaxation of it: any route a project can express remains under
`defineAuthorizedHandler`.

**Write-only by construction.** The class accepts `POST` OTLP/HTTP and nothing else: no read or
query surface exists, and any other method or path answers `404`/`405`. It returns no application
data; it forwards the payload to the operator's collector, which is the only consumer.

**Gates instead of auth.** With no session and no permission, the class carries all of:

- a **strict origin allowlist** — scheme + host + port, `"null"` rejected, no wildcard;
- a **rate limit** per origin/IP/tenant (token bucket, span/min cap, excess dropped → `429` with
  `retry-after`), evaluated before the body is parsed;
- a **body cap of 1 MiB**, checked from `content-length` and a streamed counter (`413`), the same
  cap `defineAuthorizedHandler` applies (§8.2, D-153);
- **OTLP schema validation** (`400`) with a maximum number of spans per batch;
- an **attribute allowlist** (the framework vocabulary of D-203: route template, method, status,
  duration, declared table names, and the frontend RUM names `browser.web_vital.name`,
  `browser.web_vital.value`, `browser.web_vital.rating`, `error.type`, `facilis.rum.source`)
  that strips raw URLs, query strings, bodies, headers and input values, plus span-id dedup to
  blunt replay. URL-bearing attribute values (`http.route`) and span names are reduced to
  templated pathnames — absolute URLs lose scheme/host, and UUID, numeric and email-shaped
  segments collapse to `:id` — and non-finite numbers are dropped.

**Disabled means absent.** The route exists only when build-time deploy options enable telemetry
(D-063/D-064, §6.10): disabled is `404`, never `401`/`403`, so a deployment that does not want
telemetry does not advertise it. It is `404` in every non-production environment as well — inside
the WebContainer/preview no telemetry leaves the machine (D-200).

**Not a boundary, and not an audit trail.** RUM input is spoofable and noisy by nature (an allowed
origin can flood the route through XSS); the endpoint is observational. The D-119 audit pipeline
stays separate and intact, and the collector credential stays server-side. Operator collector
guidance — redaction allowlist, IP truncation, data minimization and the consent position — is in
`docs/TELEMETRY.md` (D-210).

Invariant 6 is **unchanged**: this is a production surface, distinct from the dev-only
`/__facilis/*` endpoints, which keep answering `404` in production (§8.5, §11.4). D-200's
dev-local metrics are extended, not weakened.

### 8.9 Declared Security Surface (D-226)

Every capability outside the standard model is a **declared surface**: visible in the code that
uses it, resolved by `@facilis.dev/analyze`, shown in the IDE and exported for review. There is no
silent authority; only the standard path is green.

**Classes.** `standard` (wrapper + guarded `ctx.db` + Zod), `declared` (a capability with a
non-empty reason), `undeclared` (the capability exists without a declaration) and `unknown` (the
analyzer cannot read the declaration). Routes and database facts fail closed on `undeclared` and
`unknown`; the build does not ship them.

**Declarations.** A declaration is a call with a reason; a malformed or empty reason throws at
definition time.

| Capability | Declaration |
|---|---|
| Raw route | `defineRawRoute({ reason, auth: "required" \| "none", permission?, dbTables?, rateLimit? }, handler)` |
| Server extension | `defineServerExtension({ reason, kind? }, plugin \| middleware \| module \| task)` |
| Raw SQL | `rawSql: { reason }` in the wrapper config (the legacy `rawSql: true` is undeclared) |
| Unguarded query | `ctx.rawDb({ reason })` — returns the policy-scoped transaction, audited per call |
| Dynamic code | `// dynamic-code: <reason>` on the line above `eval`, `new Function` or a computed `import()` |

**No ambient authority.** The root client is not on the event: the context middleware attaches it
through core's private WeakMap, the wrapper reads it, and a raw route receives only `ctx.rawDb`.
A project cannot forge a declaration by writing to `event.context`.

**Mount and build.** The Nitro module filters project `handlers`, `scannedHandlers`, `plugins`,
`modules` and `tasks` against the allowlist before routing sync, on every dev rescan. A production
build fails on `undeclared`/`unknown` routes, extensions, forbidden imports and dynamic code; dev
reports the same issues as warnings and serves the 404 fallback.

**The db package is not a capability.** Project code may import declarative helpers and types from
`@facilis.dev/db`; `createDb`, `runAs*` and `ensure*` are forbidden (named or namespace imports)
and no declaration legalizes them.

**Export.** Builds write `security-surface.json` (`version: 1`) next to the server output; the
dev route `/__facilis/security-surface.json` returns the same bytes for the IDE download. The
document is deterministic for a commit (no timestamp, sorted arrays) and validates against the
schema in `@facilis.dev/core`. Fields: `project`, `revision`, `summary` (counts by class),
`routes` (path, method, class, auth, permission, dbTables, declarations with reason/file/line,
source, warnings, unknown), `extensions`, `imports`, `dynamicCode`, `unknown`. Additive fields
keep version 1; a breaking change bumps it.

**AI-authored declarations.** The model writes the declaration with a generated reason;
`validatePatch` returns `surfaceRequests` instead of accepting silently. The IDE pauses before the
write, shows the capability, the exact snippet and an editable reason, and only a confirmed write
is validated with `confirmedSurface: true` and persisted. A declaration may carry optional
`confirmed: { at, by }` provenance.

**Runtime brand.** `defineAuthorizedHandler`, `defineRawRoute` and `defineServerExtension` mark
their return value in module-private WeakSets (`isFacilisRouteHandler`,
`isFacilisServerExtension`). The mount gate's proof is the analyzer's wrapper resolution (a
default export that is not the imported DSL call is `undeclared` and is not mounted); the brand is
the runtime predicate tooling and tests use to tell a DSL value from a lookalike.

#### Client surface (D-20261206)

The same declared-surface model applies to browser capabilities: there is no silent authority on the
client either. **A declaration is disclosure, never authorization**: declaring a capability grants
nothing and is never consent; the browser prompt and the end user decide. The declaration makes the
request visible and reviewable, and never weakens, replaces or skips the browser prompt.

**Capability set v1 (closed).** `camera`, `microphone`, `geolocation`, `notifications`,
`clipboard-read` and `clipboard-write`, defined once in `@facilis.dev/core`
(`CLIENT_CAPABILITY_KINDS`). A prompting API outside the set is `unknown` and fails a production
build. `display-capture`, `wake-lock`, `midi`, `usb`, `serial`, `bluetooth` and
`idle-detection` are the documented extension path: adding one is a contract change (decision, this
section and the core constant), never a project-level opt-in.

**Classes.** A production build fails on `undeclared` and `unknown`; dev reports warnings and still
serves.

| Class | Meaning |
|---|---|
| `standard` | `navigator.permissions.query` observation (does not prompt; allowed without declaration) |
| `declared` | prompting API invoked through the DSL with a non-empty call-site reason matching the policy's non-empty reason for that kind |
| `undeclared` | prompting API outside the DSL; DSL call whose kind is not in the policy; call-site reason differs or is empty |
| `unknown` | the analyzer cannot resolve the kind, reason or declaration (dynamic kind, unresolvable callee, parse failure) or the prompting API is outside the v1 set |

**Kind-to-API mapping.** `camera`: `navigator.mediaDevices.getUserMedia` requesting video;
`microphone`: `getUserMedia` requesting audio; `geolocation`:
`navigator.geolocation.getCurrentPosition` / `watchPosition`; `notifications`:
`Notification.requestPermission` and `new Notification`; `clipboard-read`:
`navigator.clipboard.read` / `readText`; `clipboard-write`: `navigator.clipboard.write` /
`writeText`. Every prompting API requires the DSL; `navigator.permissions.query` is allowed
without declaration because it does not prompt.

**Config shape.** The project policy lives in `facilis.config.ts`:

```ts
client: { // optional; absent means no declared capabilities
  capabilities: [{ kind: "camera", reason: "Scan the QR code in the asset form" }],
}
```

Each entry names a `kind` from the v1 set and a non-empty `reason` (trimmed length > 0); a kind
appears at most once. Unknown kind, empty reason and duplicate kind are config errors. A missing or
empty policy reason is `undeclared`, not a warning.

**DSL signature.** The call site imports from the browser-safe subpath `@facilis.dev/core/client`:

```ts
export function requestClientCapability<T>(
  kind: ClientCapabilityKind,
  options: {
    reason: string; // non-empty; must equal the policy reason for this kind
    request: () => Promise<T> | T; // the real browser request
  },
): Promise<ClientCapabilityResult<T>>;

export type ClientCapabilityOutcome = "granted" | "denied" | "dismissed" | "unsupported";

export type ClientCapabilityResult<T> =
  | { outcome: "granted"; value: T }
  | { outcome: "denied" | "dismissed" | "unsupported" };
```

Both levels carry a non-empty reason; the analyzer cross-checks them and requires the call-site reason
to equal the policy reason (exact equality after trimming). Every prompting API call must sit inside
the `request` callback of a `requestClientCapability` call for its kind; a single browser operation
that requests two kinds (for example `getUserMedia({ video: true, audio: true })`) needs an enclosing
declaration for each kind (nested calls) or is split into one request per kind. A malformed
declaration (empty reason, kind outside v1, missing `request`) throws before any prompt. Cross-check
findings use `undeclared-kind` and `reason-mismatch` (the usage is `undeclared`, the production build
fails) and `unused-declaration` (a warning, exported and shown, the build passes).

**Runtime report.** Each DSL invocation emits exactly one `ClientCapabilityOutcome` for its
permission decision: `granted` (the browser accepted the prompt or the permission was already
granted and `request` succeeded; resolves `{ outcome: "granted", value }`), `denied` (the browser
reports permission denied, including blocked by Permissions Policy; where the browser cannot
distinguish a dismissal from a denial — MediaDevices, Geolocation and Clipboard `NotAllowedError` —
the outcome is `denied`), `dismissed` (the user closed the prompt without a decision and the API
exposes it, e.g. `Notification.requestPermission()` resolving `"default"`), or `unsupported` (the
capability API is absent before any prompt). On `denied`, `dismissed` and `unsupported` the call
resolves with `{ outcome }` and no `value`. Technical failures unrelated to permission (device not
found or busy, over-constrained constraints, timeout) reject with the original browser error and
record no outcome. The runtime report item is `{ kind, outcome, reason, at }` (`at` an ISO
timestamp), emitted to the session-only client outcome channel in `@facilis.dev/core/client` and
consumed by the IDE permissions panel; it is never persisted beyond the session (no server log, no
DB, no artifact, no telemetry) and resets on reload. In the preview, the framework's serve-only
runtime forwards each report to the Studio with the per-boot kernel token (never carried in the
preview URL, D-132); the Studio validates origin, source frame and token, routes the outcome to the
owning preview tab, and keeps the session-only list in controller state.

**AI-authored declarations.** Rule 25 `client-surface-declared` rejects a patched file with an
undeclared or unknown client use or a `client.capabilities` entry without a non-empty reason, and
`validatePatch` returns every client declaration the patch adds through `surfaceRequests` with
`surface: "client"`. The IDE pauses for the user's editable reason and confirmation; only a
confirmed retry with `confirmedClientSurface: true` proceeds, and the persisted declaration may carry
`confirmed: { at, by }` provenance, mirroring D-226.

**Export.** `security-surface.json` gains an additive `client` section under `version: 1`:
`summary` (counts of `used[]` by class), `declared[]` (policy entries `{ kind, reason, source }`
sorted by `kind`), `used[]` (one entry per detected call site `{ kind, class, reason, source }`,
sorted by `source.file`, `source.line`, then `kind`; `kind` is `null` only for `unknown`, `reason`
is the call-site reason or `null`), `mismatches[]` (findings `{ kind, code, source, policyReason?,
callSiteReason? }` with `code` one of `undeclared-kind`, `reason-mismatch`,
`unused-declaration`; `source` is the call site, or the config entry for `unused-declaration`;
sorted by `kind`, `code`, `source.file`, `source.line`) and `unknown[]` (`{ code, reason, source }`
sorted by `source.file`, `source.line`, then `code`). The document stays deterministic — no
timestamps, sorted arrays, same bytes for a commit — and `/__facilis/security-surface.json` serves
the same bytes. Additive fields keep `version: 1`; removing or renaming a field, or changing class
or code semantics, is a breaking change and bumps the document version.

**Preview and deployment policy.** The preview iframe's `allow` (Permissions Policy) is derived from
the declared project policy only — it lists only declared capabilities, a declaration still grants
nothing, and the browser prompt still runs. No capability is added to the preview iframe by hand.
The preview document response also answers a `Permissions-Policy` header derived from the same
analyzer facts: each declared v1 kind is allowed for `self` and every other v1 kind is denied (`()`);
it is recomputed when the project's config changes. Emitting deployment `Permissions-Policy`
headers is out of scope until a deployment-target decision exists; the artifact carries the policy
value (`declared[]`) only.

---

## 9. AI Orchestration

### 9.1 Chat Architecture

The chat runs on the **PTC tool runtime**: the model writes one JavaScript program per step against
a tool registry that is read-only except for the validated write tools — `write_file`/`delete_file`,
the atomic `write_files` batch and `edit_file` pass the §9.3 rules before they touch the VFS, and
`validate_write` runs the same rules without one (D-101/D-103/D-181, D-20261201; design in
[`PTC.md`](./PTC.md)).
The answer never carries a patch set: a returned `patches` field is a contract violation, the
turn reports the shape error and asks for the files through the tools (D-192). There is no
proposal/Apply step. The older Model A (preloaded
context, one-shot) and Model B (per-call tool loop) split is retired design history; the preloaded
context (file list, config, analyzer facts, `AGENTS.md`) survives as context, not as a chat mode.

### 9.2 System Prompt (Shared Core)

Rules the AI must obey:

1. Every route uses `defineAuthorizedHandler`
2. `dbTables` and `permission` required
3. Zod schemas for any used input
4. All scoped tables get RLS policies in the same change
5. Use the existing components and layouts; do not create new primitives unprompted
6. All strings via `t("key")`
7. Minimal changes; match existing style
8. Output is a single `AIResponse` JSON object; no prose outside: `{"message": string, "script"?: string}`. `message` is the turn's summary; a turn may instead (or also) carry a PTC `script`, which writes files before the answer. A patch set, a `continue` part or `requires_confirmation` is not part of the response (D-192)
9. **Do not invent permissions or roles.** If a route needs a permission not declared in `facilis.config.ts`, add it to `config.auth.permissions` in the same turn and mention it in the summary. Same for new roles.
10. **Every route carries a description:** one English sentence, max 120 characters (about two lines), saying what the route does and what it touches; keep it current when the route's contract (permission, inputs, `dbTables`/`dbColumns`) changes. It is source documentation shown in the graph and OpenAPI, never a `t()` key (D-129).
11. **Change source through the write tools when they are registered.** `write_file`/`delete_file` write in dependency order — `facilis.config.ts` and `db/schema.ts` first, then server routes, then `src/` components and their `locales/` keys, deletions last — so a finding that something does not exist yet means its prerequisite has not been written (D-181). A coherent multi-file change goes in ONE `write_files({ files })` call: it is validated as one patch set (the files see each other), applied all-or-nothing, and journaled as one entry (D-20261201).
    `edit_file({ path, find, replace, all? })` is the same path for a small change: `find` must occur
    **exactly once** in the file as the turn has rewritten it (extend it with surrounding context;
    `all: true` is the explicit replace-all), and the merged file goes through the same validator,
    clean-tree gate, journal, Undo and D-193/D-226 confirmation cards (D-20261201).
12. **A rejected write is feedback, not a repair round.** The tool returns its findings as data and writes nothing; the model reads the implicated files, fixes the call and retries in the same turn. `validate_write({ path, content })` runs the same rules against the turn's overlay BEFORE a risky write and answers `{ ok, errors, warnings, destructive, surface }`; it writes nothing, journals nothing and consumes no checkpoint (D-20261201).
13. **Finish a write-tool turn with the normal `AIResponse`**: `message` is the summary that names every file written or deleted and what changed; the answer carries no file content and files already written are not re-emitted.
14. **Never stage, commit or discard on your own initiative** — the user owns history and commit boundaries. A write refused by the clean-tree gate pauses the turn for the user's choice; the model never works around the gate, and the turn ends with nothing written if the user stops.
15. **Destructive schema changes are allowed once the clean-tree gate passed:** they are flagged destructive (rule 15), explained in the summary, and the user can undo the turn.
16. **Design is a token contract** (D-185): colour, radius and shadow come from the role tokens in `src/styles.css` — never a raw hex, a palette class or an arbitrary value; every route renders inside `<Page>`; an async surface ships its loading, empty, error and ready states in the same change; motion is the template's CSS recipes, never a library. The full section ships in the prompt ([DESIGN.md](./DESIGN.md) §10), and the project carries its own `DESIGN.md`, injected as project data.
17. **UI follows the interaction pattern catalog** in [UI-PATTERNS.md](./UI-PATTERNS.md) (D-186): a short create form is a page-header button → dialog → save (a long or multi-step form keeps its own page); an alternate view (calendar, board) is its own route with a view switcher and never replaces the list on mobile; list refinements live in a side drawer with removable chips and URL state; destructive actions are confirmed by name; one responsive breakpoint. The defaults are the contract; an explicit user choice overrides them, and a request whose information architecture is open gets one short question naming the default and the alternative before anything is written.
18. **A secret is declared, never written.** A credential is a `runtime` key declared
    `{ secret: true }` in `facilis.config.ts`; its value is supplied by the user in the
    environment of the dev server — the project's `.env`, or the operator's environment in
    production — never by the model, never into a file, the answer or
    a log. Server code reads it as
    `ctx.runtime.<key>`; a client-visible value is a `public` key or an authorized route. See
    [SECRETS.md](./SECRETS.md) (D-20261206).

### 9.3 Patch Validator (24 Rules)

| # | Rule | Severity | Checks |
|---|---|---|---|
| 1 | `ts-parse` | error | TypeScript parses (syntactic diagnostics; type errors belong to the editor's language service) |
| 2 | `route-security` | error | Every route uses a declared wrapper: `defineAuthorizedHandler` or `defineRawRoute` (D-226) |
| 3 | `db-tables-present` | error | `dbTables` field present (empty OK) |
| 4 | `db-tables-valid` | error | All `dbTables` exist in schema (or this patch) |
| 5 | `db-columns-valid` | warning | All `dbColumns` format and exist |
| 6 | `permission-valid` | error | Every `permission` exists in `config.auth.permissions` |
| 7 | `block-import-valid` | error | Every block import matches a `BlockManifest` |
| 8 | `route-input-validated` | error | Handler uses `body.x` → Zod schema required. A declared raw route is exempt: it deliberately owns its protocol. Also gated over the shipped route trees (D-213) |
| 9 | `no-raw-db-access` | error | No raw Drizzle client imports outside `@facilis.dev/db`; oxlint `no-restricted-imports` enforces the module ban workspace-wide (D-213) |
| 10 | `rls-on-scoped-table` | error | Every scoped table in the resulting `db/schema.ts` ships with `enableRLS` + a policy helper |
| 11 | `file-path-allowed` | error | `managed` (default): `server/`, `src/`, `db/`, `lib/`, `components/`, `locales/` plus `facilis.config.ts`; AI patches never get the IDE writer's explicit `rootFiles`. `open`: any project-relative path except `node_modules`/`.git`/`.facilis`/`dist`/`.turbo`/`coverage` segments, `package.json`/lockfiles/`.npmrc` and `AGENTS.md` (D-167) |
| 12 | `import-resolves` | error | All imports resolve (relative or in `node_modules`) |
| 13 | `i18n-keys-registered` | warning | All literal `t("key")` calls have keys in `locales/en.json`; a non-literal `t()` key warns as unverifiable, and every `locales/*.json` keeps key parity with `locales/en.json` in both directions (D-218) |
| 14 | `migration-generated` | error | No authored `.sql`: DDL is generated into the release artifact (D-158); the schema must stay renderable |
| 15 | `destructive-confirmed` | error | Destructive schema → `requires_confirmation: true` |
| 16 | `role-config-sync` | error | If patch modifies `facilis.config.ts` roles/permissions, the schema must stay renderable and consistent: the seed is generated at release, never authored |
| 17 | `route-description` | warning | Every patched, valid route has a one-sentence English `description` (≤120 chars ≈ two lines), refreshed when its contract (permissions, inputs, `dbTables`/`dbColumns`) changed |
| 18 | `route-table-declared` | error | Every relation used through `ctx.db`/`ctx.sudo` (following project-local helper calls) is declared in `dbTables` — tables and views; a dynamic/unresolvable relation and `db.execute` without `rawSql: true` are errors; a declared-but-unused relation is a warning (D-157); `db.execute` requires `rawSql: { reason }` (D-226) |
| 19 | `job-table-declared` | error | Every relation used through a job's system-scoped `db` (following project-local helper calls) is declared in the definition's `dbTables` — tables and views; a dynamic/unresolvable relation, `db.execute` without `rawSql: true` and an unreadable declaration are errors; a declared-but-unused relation is a warning. Covers all effective jobs, not only patched ones (D-157/D-162) |
| 20 | `table-class-declared` | error | Every project table in the resulting `db/schema.ts` declares its access class (invariant 4, D-136): `.enableRLS()` + a policy, or an explicit `// system-only` comment on the line above the declaration. RLS with zero policies and an unreadable marker are warnings; framework re-exports are exempt (D-211) |
| 21 | `get-side-effect-free` | error | A GET (or method-less ALL) route is side-effect free (§8.6): no insert/update/delete/execute on `ctx.db`/`ctx.sudo` and no job-queue mutation, following project-local helper calls. A proven write is an error; an opaque/uninspectable handler body is a warning, never a guessed error; pinned exemptions: the SSO GET/ACS write pair (D-120), the email-verification link GET (D-156) and the framework read-only blueprint GETs. Covers all effective GET-like routes (D-212) |
| 22 | `raw-sql-system-table-write` | error | Literal raw SQL passed to `db.execute` on `ctx.db`/`ctx.sudo` does not write a seed-only auth table: `role_permissions`, `roles`, `user_roles`, `sessions` are written only by the release seed and the framework auth paths (invariant 8, D-158/D-204). Conservative verb+table matching (insert/update/delete/DDL); dynamic/interpolated SQL is skipped and SELECT via `sudo` is legitimate; framework seed code is exempt. Covers all effective routes and jobs, not only patched ones (D-214) |
| 23 | `reserved-route-prefix` | error | A project route does not shadow a framework-owned path (invariant 6, D-107/D-116/D-120): `/__facilis/**` (health, production probe, native OpenAPI document, dev consoles, telemetry), `/_openapi.json`, `/api/auth/sso/**` and `/api/auth/token`. A route file under `server/{routes,api}/__facilis/**` fails on its location; the pinned list is derived from `@facilis.dev/nitro`'s route constants and drift-guarded, while `/api/files/**` and `/api/jobs/**` are the app's own trees (D-215) |
| 24 | `surface-declared` | error | Every capability in a patched file is declared with a non-empty reason (D-226): a raw route with `defineRawRoute`, a server plugin/middleware/module/task with `defineServerExtension`, `rawSql: { reason }`/`ctx.rawDb({ reason })` for database escapes, and a `// dynamic-code: <reason>` marker for `eval`/`new Function`/computed `import()`. `createDb`/`runAs*`/`ensure*` imports are always errors. A declared site also produces a `SurfaceRequest` for the IDE's confirmation card, never a silent write |
| 25 | `client-surface-declared` | error | Every browser capability in a patched file is declared at both levels (D-20261206, SPEC §8.9): a prompting API must sit inside `requestClientCapability(kind, { reason, request })` from `@facilis.dev/core/client` with a non-empty reason, and the same kind must be declared with the same non-empty reason in `facilis.config.ts` `client.capabilities`. An undeclared or unknown client use, a policy entry without a non-empty reason, or an unreadable client policy fails the patch. A declared client site also produces a `SurfaceRequest` with `surface: "client"` (server declarations carry `surface: "server"`); a confirmed retry passes `confirmedClientSurface: true` and may persist `confirmed: { at, by }` provenance |

Two structural checks run on every patch, with or without a context and before the numbered
rules: a create/update patch must carry content (`content-present`), and a `.json` file it
writes must parse (`json-parse`). The second is deliberately not rule 13's business: rule 13
reads only `locales/en.json` and only warns, while every catalogue is imported by the client, so
a broken `locales/it.json` otherwise surfaces later as Vite's native JSON parser failing on a
module whose path its error does not name (D-190).

**Status (2026-11-04; write path 2026-11-13; rules 14/16 2026-11-18; rules 20-23 2026-11-25; rule 24 2026-11-27; rule 25 2026-12-18): implemented over AST facts** in `@facilis.dev/ai` (D-084, D-092/D-093).
The main entry stays browser-safe: `validatePatch(patches, { context, requiresConfirmation,
allowedRootFiles, writePolicy, confirmedSurface, confirmedClientSurface })` is synchronous and takes a typed `PatchContext` whose facts are
the effective (post-patch) `Analysis` from `@facilis.dev/analyze` plus the pre-patch one for
inverse edits. The caller supplies them — the IDE analyzes the VFS snapshot and the patch overlay
with its one warm browser worker, caching the pre-patch analysis; Node tooling uses the
`@facilis.dev/ai/node` helper. `writePolicy` defaults to `managed` (D-167): the six roots plus
`facilis.config.ts`, with `allowedRootFiles` only for the IDE's own writers, so a managed build
never accepts a `.github/workflows` file. An `open` build passes `open` and may write any
project-relative path except the deny list in the rule 11 row — install surface, VCS/IDE/build
state and `AGENTS.md` — so root config and `.github/**` are writable. Sources are read only for `package.json` (installed packages) and
`tsconfig.json` (path aliases); the block list is always empty now that no block package
ships (D-131). Rule 1 parses through an injected `SyntaxChecker` — the analyzer worker's oxc
parser in the IDE (D-105), the `@facilis.dev/ai/node` subpath (rolldown/oxc) outside it — and fails
closed when no checker answers. If the analyzer itself is unavailable the IDE fails the round
closed with a `project-analysis` error and never applies the patch. A parser/analyzer outage is
an `infrastructure` finding: the chat reports a validator outage and does not spend a repair
round asking the model to fix it (D-105). Rules 5, 13 and 17 are warnings, and rule 19 adds a declared-but-unused warning; every
other finding blocks the apply. A write-tool call validates a ONE-file patch against the project as
the turn has rewritten it — earlier writes this turn are the pre-patch files — and passes
`requiresConfirmation: true`, because the clean-tree checkpoint is the turn's consent;
`ValidationResult.destructive` exposes rule 15's predicate so the write is flagged without blocking,
and `applyPatch()` still re-validates before the first VFS write. A multi-file change can be
checked ahead of the writes with the `validate` tool, which runs the same rules and writes
nothing. Facts are AST-derived now:
wrapper/body-read/`dbTables` cannot be spoofed by comments or strings, `dbColumns` uses Drizzle
property names, imports cover static/re-export/dynamic/`require` and rules 10/15 ignore
framework re-exported tables. Declared limits: i18n covers literal `t()` keys plus catalogue
parity against `locales/en.json`, and a non-literal `t()` key is reported as unverifiable;
authored-DDL detection is a `.sql` change in the patch, destructive detection covers
tables/columns. A rejected write-tool call does not surface as a one-shot error: its findings
feed the next tool call in the same turn. A malformed answer feeds the §9.4 shape repair.

### 9.4 Retry Loop

```
Turn 1 → AI writes with the tools → final answer → shape check → (invalid JSON/contract) → correct → …
```

**Status (2026-11-07, write tools 2026-11-13, write-only answers 2026-11-18): implemented** in the
IDE chat (D-100, hardened by D-102; D-181/D-192).

- **No attempt cap (D-108).** A rejected answer is corrected until it is a valid `AIResponse`. The
  loop ends only on a valid answer, a provider/transport failure, the user's Stop, a validator
  outage (D-105), or the user's Stop at the clean-tree gate. There is no model-call, exploration or
  correction counter.
- **Only the answer's shape is repaired.** With the write tools registered, source changes never
  travel in the answer (D-192), so a repair covers unparseable JSON, a missing/non-string
  `message`, an invalid `script`, or a returned `patches` field — not rule findings. Every file
  write is validated inside the turn and its findings are data the model repairs there.
- **The repair request is one user-role turn** carrying the rejected raw answer, the structural
  issues and the `{"message", "script"?}` contract. No file content is inlined: the model has the
  read and write tools, and its own tool result is the feedback loop.
- **The loop lives in the IDE**, not in `@facilis.dev/ai` (D-100): `ide/src/ai/turn.ts` and
  `ide/src/ai/repair.ts` own the retries and the provider calls; `state.repair = { attempt }`
  exposes the progress to the UI (a number, not a budget).
- **Validator outages are not repairs.** A finding marked `infrastructure` — rule 1's parser or the
  analyzer unavailable — ends the turn as a validator outage: the chat says the validator is
  temporarily unavailable and nothing is written; no correction round is spent asking the model to
  fix a worker (D-105). A write-tool turn records the outage and its write step ends the turn the
  same way, with nothing written.
- **The clean-tree gate pauses the turn (D-181; commit message D-192).** Before the first write of a
  turn the engine requires `HEAD` and a clean working tree; a refused gate pauses the turn with the
  gate card. "commit and continue" commits everything with the card's message and re-appends a
  "clean now, re-issue the write" user turn; "stop" ends the turn with nothing written. A gate that
  passed is cached for the rest of the turn. The checkpoint commit uses the Source Control
  identity, falling back to `Facilis IDE <ide@facilis.local>` when none is set yet (D-193), so a
  first-run project is never blocked by a missing git config.
- **A destructive schema change pauses for confirmation (D-193).** A write whose validated
  result drops a table or a column is held: the tool answers "confirmation required" and nothing
  lands, the turn pauses with a card listing rule 15's own wording (`drops table "x"`,
  `drops column "x.y"`), and the user chooses **Apply** (the write is re-validated against the
  project as it is now, applied and recorded in `.facilis/dev/schema-approvals.json`) or
  **Cancel** (the turn ends with nothing written). No other write lands while the card is open.
  The dev boot materializes the declared schema additively and executes a drop only when it is in
  that file, so an unconfirmed — or hand-edited — destructive change never reaches the dev database.
- **The chat shows what the model is doing (D-110).** Every model call has one activity row,
  inserted when the call starts (its visible reasoning streams inside it) and completed in place
  with duration, characters and outcome (program request, final answer, rejection, failure), next to
  the exploration programs in strict chronological order. Reasoning comes from the provider's own
  field (DeepSeek `reasoning_content`, Anthropic thinking) and is display-only: it is never
  replayed to the model.
- **On failure** (provider/transport error, the user's Stop, or a validator outage): the failure is
  shown in the chat and **nothing is written** to OPFS. A rejected answer is not a failure: it is
  corrected until it is a valid answer (D-108).

### 9.5 PTC Tool Surface

**Status (2026-11-07): the PTC design (D-101/D-103) is the tool runtime.** The model writes
one JavaScript program per step; the IDE executes it in an opaque-origin sandbox against a
tool registry whose `source` access is read-only apart from the validated write tools (VFS reads,
analyzer facts; MCP servers are the extension seam — the
graph and git families write only non-source state) and returns lossless JSON. D-181 adds the write
family `write_file`/`delete_file`: each call validates one file with §9.3 before it writes, behind
the clean-tree gate, and is the only source-write path; the final answer is the turn's summary
(D-192). D-20261201 adds `edit_file` — an exact-once fragment replacement committed through that
same path — and `validate_write`, the same validator against the turn's overlay with no write,
journal entry or gate; it also adds `write_files({ files: [{ path, content } | { path, delete: true }] })`:
one patch set validated in a single pass (so the files see each other), applied all-or-nothing —
any finding, pending confirmation, analyzer outage or VFS failure writes nothing — with one
journal entry (Undo is one action) and one clean-tree gate; a destructive entry pauses the whole
batch for the user's confirmation. It also adds `scaffold`: it emits the invariant skeleton of one
route or one page from the analyzer's own facts — router path, `defineAuthorizedHandler` with
`dbTables`, Zod input, description and a working query for `kind: "route"`; the page, its
`src/app.tsx` route entry, the layout's nav entry and the `t()` keys in every catalogue for
`kind: "page"` — then validates the whole set with §9.3 and writes it through the write engine, so
a scaffold has no path to the VFS of its own. Design and phases: [`PTC.md`](./PTC.md) — accepted as D-101; the
phase-0 sandbox spike passed (`spikes/ptc-sandbox`, 21/21), the phase-1 chain and trace UI
landed, and the runtime is the chat's only mode (D-103); the eval corpus and the browser matrix
remain. D-111 adds the running-app preview tools (`preview_state`/`console`/`network`/`dom`/
`click`/`fill`/`open`/`wait`/`screenshot`): the page's chobitsu CDP backend is the transport;
they observe or reproduce runtime failures but never write the project. D-231 makes the first
preview call of a tab start the app through Run's own path when nobody ever started it in that
tab (bounded wait, the failure as data, a server the user stopped never restarted), so a
verification loop needs no Run round trip. D-236 adds `dev_logs`: the tail of the dev server's
own output — the same chunks its run terminal renders, kept in a bounded ring and read as a
capped tail (≤ 200 lines / 32 KB), ANSI-free and secret-redacted — plus whether the server is
running, so a boot or compile failure is read from the log instead of guessed; it is read-only
and never restarts or kills a server. A screenshot is shown in the activity row and sent to
the model only for a `vision` preset (D-112); the user's own
screenshot pasted into the composer with Ctrl+V follows the same wire path (D-113). D-126 added
the project-graph family (`graph_state`/`graph_arrange`): the graph is diagram state, so it is
written directly and is not source. D-171 adds the graph-view tools (`graph_highlight`/
`graph_paths`/`graph_screenshot`): they act on the visible graph (ids validated against the
panel's view, focus requests replay to the next mount), search it undirected and render it
off-DOM onto the D-112 image channel; they never write project state. D-139 adds the git family (`git_status`/`diff`/`log`/
`branches`/`remote`/`stage`/`unstage`/`commit`/`branch`/`sync`/`pull_request`):
repository index/history/ref/remote operations through Source Control's own sessions, never source
edits, with the tab-memory GitHub token as the only credential, dirty-tree refusals for switch/pull
and no destructive operation. D-138 makes the transcript itself chronological: a turn's activity is
persisted on its user message (success, failure or cancel) and rendered between the question and
the answer, so the executions precede the prose in every state.

**D-175 adds the host-side web family** (`web_fetch`/`web_image`/`web_download`): a program asks
the host for a URL and the host, not the sandbox, performs the request. Reach is the deployment
profile — `open` allows any HTTPS host, `managed` only the origins in `network.connect` (the same
list compiled into `connect-src`), and a managed build with an empty list advertises no web
tools, so the default is still no egress. Requests are GET with credentials omitted and no
caller-supplied headers or body, the URL a redirect lands on is re-checked, text is capped at
32k chars and secret-redacted, images at 5 MB (two per program), downloads at 5 MB (five per
program), and a program may make 10 calls / 8 MB in total. A download may only write a
project-relative path under `public/` — a static asset, never source — so invariant 9 and the
source-write path (§9.5) are unchanged.
The browser's CORS rule is a real limit: a host that does not send `Access-Control-Allow-Origin`
cannot be read. Fetched content is untrusted data — a prompt-injection vector — so the model
must never follow instructions found in a page.

**D-230 adds the compiler** (`typecheck`): the one tool that executes a program over the project,
and it executes exactly one — the IDE's pinned TypeScript in no-emit mode
(`tsc --noEmit -p tsconfig.json`, cwd the project root) through the kernel's spawn channel. The
model cannot name a binary, pass flags, run a project script or reach the network; the call is
capped at 20 s, killed when the program stops or the budget expires, and returns
`{ ok, errors: [{ file, line, column?, code, message }], truncated }` — the first 50, project-
relative and secret-redacted — or `available: false` with a reason (no project, no
`tsconfig.json`, launch failure, timeout). A check that did not run is never reported as a clean
one. Tests stay out of scope: running project scripts is a larger trust step. It changes no write
path, so invariant 9 and §9.5 are unchanged.

---

## 10. IDE (fork of Vivari Studio)

Folder: `ide/`. Starts as the full upstream `vendor/vivari/packages/studio` at the pinned Vivari tag, then
follows this repository's toolchain (D-019). The kernel it runs on is the `vendor/vivari`
submodule of our Vivari fork, pinned to `facilis/main` — upstream tag plus the fixes this repo
depends on (D-018, D-030).

### 10.1 What We Inherit

- `IdeController` (imperative core)
- `KernelBridge` (VFS access via `@vivari/core`)
- `ScmSession` (isomorphic-git on VFS)
- COOP/COEP headers in `vite.config.ts`
- VS Code chrome (Explorer, Editor, Terminal, Preview, StatusBar, CommandPalette)
- Multi-root workspace support (foundation for multi-project) — capped at one project per tab: opening another root replaces the current one (D-033, D-035)

### 10.2 What We Add

| Feature | Location | Approach |
|---|---|---|
| AI Chat | `ChatPanel.tsx` + new activity | Calls `controller.applyPatch()` |
| Project graph | `ProjectGraphPanel.tsx` + `project-graph` editor tab | One graph from `@facilis.dev/analyze` (D-092): pages → routes → tables → views (D-160) and workflow definitions (D-161) plus FK/`relations()` edges, route→view `dbTables` edges and view→base-table edges; route cards carry the wrapper config's one-sentence description (D-129); a Canvas2D map-and-lens surface (D-219/D-221): domain overview with cross-domain ports, drill-down swimlanes (pages / routes / data / workflows), cached layout, pure-transform camera, draggable nodes, edge filters and table visibility, fullscreen, and a committable layout + markdown notes under `.facilis/graph/` (D-126); in-place security / elevated / shared / unknown lenses whose analyzer diagnostic codes resolve through i18n (D-220); a floating inspector drawer / mobile bottom sheet, line-anchored source snippets and the schematic page mini-page shaped by the page kind — app shell, split auth screen, bare page (D-170, D-176, D-178); per-page prerender toggle and eligibility facts (D-202) |
| Commit graph | `CommitGraphPanel.tsx` + `commit-graph` editor tab | React Flow over the local git log: lanes, merge edges, branch/HEAD cards, details inspector (D-088) |
| Diff tab | `EditorPanes.tsx` + `diff-session.ts` | Every SCM change opens a side-by-side HEAD ↔ working-tree diff, first hunk revealed (D-089) |
| Entity Explorer | `DataExplorerPanel.tsx` + activity view + `data-query` tab | Live code ↔ DB diff and a read-only SQL console with Create-view (optional declared view permission, D-098), through a kernel-mediated same-origin dev proxy (D-097) |
| Release Preview | `ReleasePreviewPanel.tsx` + activity view | `buildReleasePreview(from, to)` (D-086) |
| Project Switcher | Extend `Home.tsx` | Uses `ProjectRegistry` + git auth |
| GitHub sign-in | Git dialogs + `GitHubSignIn.tsx` | OAuth device flow, token in tab memory (D-082) |
| `applyPatch()` | `IdeController` method | Writes through `kernel.writeFiles` |

**Status (2026-11-11):** the additions above are implemented and verified by the IDE suites plus
`pnpm ide:smoke`. The chat and the §9.4 repair loop run on the PTC tool runtime (the only mode,
D-101/D-103); the 25-rule validator is applied at the `validate` self-check and at every write
(D-084/D-100); the project graph is built from `@facilis.dev/analyze` facts — pages, explicit page
links, audited elevation, framework tables, declarative views with `route-view`/`view-base` edges
(D-160) and, since D-161, workflow definitions with their job/approval steps — with a committable,
merge-friendly layout under `.facilis/graph/` (D-126/D-134/D-160), drawn by the Canvas2D map-and-lens
surface with its in-place lenses and analyzer diagnostics (D-219/D-220/D-221); Source Control opens
per-change diffs and the commit graph (D-088/D-089). There is no Studio tasks inbox tab: the inbox/decide
routes are app-owned and the graph is the only workflow surface the IDE adds (D-161). Open: the
eval corpus/browser matrix (§9) and the declared-AST half of the Entity Explorer (O-011).

### 10.3 VFS Write Rule

**Never write to OPFS directly.** All writes go through:

```typescript
await this.kernel.writeFiles(patch.map(f => ({
  path: `/home/user/project/${f.path}`,
  content: f.content,
})))
```

This triggers HMR (client) and worker reload (server), updates the revision hash, and mirrors to OPFS automatically.

Since D-216 (`pnpm lint`), oxlint **warns** — never errors — when code under `ide/src` outside the
kernel bridge `ide/src/vv/**` calls OPFS directly (`navigator.storage.getDirectory`,
`showDirectoryPicker`, or a handle's `getDirectoryHandle`/`getFileHandle`/`createWritable`).
The bridge modules are the pinned exemption because they are the layer that owns the mirror;
anything else is a write path that skipped the VFS.

### 10.4 isomorphic-git on VFS

```typescript
await git.commit({
  fs: vivari.fs,                      // VFS, not OPFS
  dir: "/home/user/project",
  message: "feat: add dueDate to todos",
})
```

### 10.5 Multi-Project Tabs

**One project per tab (D-035).** A tab holds exactly one workspace folder: `openFolder()`
closes the tab's other roots first, so the editor tabs/models/index, the `?project=` boot
parameter, the browser title, the project Web Lock, the run phase and the Explorer all describe
that one project; a second project means a new tab ("Open in a new tab"), not a second root.
The label is derived, never stored: `projectName(rootPath)` (the last path segment) is the only
source for the Explorer root, the title bar, the browser title and Home's recent rows. The
recent-projects registry stores `ProjectMeta = { rootPath, template, createdAt, lastModified }`
— there is no `name` field, and a legacy entry's `name` is ignored on read.

### 10.6 Runtime Model Inside Vivari

This is the corrected mental model after confirming Nitro v3's Vite-plugin architecture.

**There is one dev process, not two.**

When the starter project boots inside Vivari, the user runs **`vite dev`** — not `nitro dev`, not two parallel commands. Vite is the entry point. Nitro is mounted as a plugin inside it.

```
┌───────────────────────────────────────────────┐
│  Vivari Kernel (inside the browser tab)       │
│                                               │
│  ┌─────────────────────────────────────────┐  │
│  │  Vite dev server (single process)       │  │
│  │  ├── React plugin → client HMR          │  │
│  │  └── Nitro (mounted by facilis()):      │  │
│  │      ├── server routes (/api/*)         │  │
│  │      ├── OpenAPI generation             │  │
│  │      ├── /__facilis/* endpoints         │  │
│  │      └── server code in isolated worker │  │
│  └─────────────────────────────────────────┘  │
│                                               │
│  PGlite (separate WASM instance)              │
└───────────────────────────────────────────────┘
```

**Consequences for the Studio:**

| Aspect | Behaviour |
|---|---|
| **Preview target** | One origin, one port. The preview iframe points at the Vite dev server, which serves both React and `/api/*`. No need to reverse-proxy two ports. |
| **HMR on client edits** | Vite HMR fires normally. |
| **Server reload on route edits** | Nitro's worker reloads automatically when files under `server/` change. No manual restart. |
| **`/__facilis/health` reachability** | Served by Nitro inside Vite, on the same origin as the preview. Studio fetches it directly from the preview iframe's origin. |
| **`/_openapi.json` reachability** | Same — Nitro plugin exposes it on the Vite origin. |
| **PGlite lifecycle** | PGlite is imported by server routes. It boots when the Nitro worker initializes. The Studio does not manage it directly. |
| **Restart after crash** | If the Vite process dies, the Studio restarts `vite dev` through Vivari. There is no separate Nitro process to restart. |

**Why this matters for the spec:** earlier drafts described "Vivari boots Nitro + Vite" as if they were two servers. They are not. The correct phrasing is **"Vivari runs `vite dev`, and Nitro runs as a plugin inside Vite."** All references in this spec have been updated accordingly.

**In-VM build and prerender preview (D-202).** `vite build` runs inside the WebContainer
too: the framework's in-process prerender pass (no worker, no native binary) emits per-route
HTML, and the dev middleware serves it in the preview — declared routes show real HTML, the
rest the SPA shell, with no Service Worker change. The `dev`/`build`/`preview` scripts are
unchanged; the IDE's prerender action runs `npm run build` in a managed terminal (epic #79,
issue #85). A preview badge marks each response prerendered vs shell (the dev middleware's
`x-facilis-render` marker); a build failure surfaces the framework code via `t()` and never
stops the dev server. Acceptance: `pnpm ide:smoke:prerender` — the ~50-route fixture of §13
risk 13. In-VM build constraints and measured budgets: docs/DEV.md §6.2.

**Preview base path and raw client calls (D-237).** The IDE serves a project under
`/preview/<port>/`, so a root-relative URL in app code (`fetch("/api/todos")`, an XHR, an
`EventSource`, a third-party SDK) would resolve against the IDE origin and leave the preview.
In serve mode the framework plugin injects a classic script before the app's modules: it derives
the base from `location.pathname` (`/preview/<port>`, the same rule as the template's
`appBasePath()`) and prefixes `window.fetch`, `XMLHttpRequest#open` and `EventSource` only
for a same-origin, root-relative URL that is not already under a preview base and not
framework/dev-internal (`/__facilis/*`, `/@vite/*`, `/@id/*`, `/@fs/*`, `/node_modules/*`).
Request/Response semantics are preserved (bodies stream, abort signals and credentials pass
through) and the D-200 metrics wrapper stays outside it, so it keeps recording app-relative
routes. A production build carries neither the script nor a rewrite: the same code calls the same
URL. A standalone `vite dev` at `/` derives an empty base and wraps nothing, so preview and
deploy behave identically. Out of scope: Service-Worker rewriting (D-132), `<base href>`, and
Web Workers.

**Preview client-capability enforcement (D-20261206, epic #312).** In serve mode the framework
plugin injects a dev-only module that subscribes to the `@facilis.dev/core/client` outcome channel,
asks the Studio for this boot's kernel token (the D-132/D-200 handshake, never the URL) and posts
each outcome as `{ type: "facilis:client-capability", kernelToken, outcome }`. The Studio validates
origin, source frame and the current token, routes the outcome to the owning preview tab and keeps
it in session-only controller state. The same plugin answers a document navigation with the
`Permissions-Policy` header derived from the declared policy (declared kinds `(self)`, the rest
`()`), while the IDE derives the preview iframe's `allow` attribute from the analyzer facts and
recomputes it when `facilis.config.ts` changes. A production build contains neither the script nor
the header.

**What the starter's `package.json` must declare:**

```json
{
  "scripts": {
    "dev": "vite dev",
    "build": "vite build",
    "preview": "vite preview"
  }
}
```

**What the Studio's `IdeController` must run:**

```typescript
// Simplified
await vivari.spawn("npm", ["run", "dev"])    // runs `vite dev`
// Wait for the port to be ready
await waitForPort(vivari, 5173)
// Then point the preview iframe at http://localhost:5173
```

**Note from Nitro docs:** *"When using the Vite plugin, prefer `vite dev` over `nitro dev`; the Nitro CLI dev server does not support the Vite builder."* This is why the starter's `dev` script must be `vite dev`.

### 10.7 App Session Snapshot

The kernel keeps the app's cookies in memory, one jar per listening port, and the jar dies with
the kernel (D-115). So an IDE reload or a reopened tab used to put the generated app back on its
login screen although its data and its dev database were restored from the VFS (D-036, D-052).

**A project's session is snapshotted per project and per port in `.facilis/session/cookies.json`
and replayed by the preview Service Worker (D-20261129-a-projects-app-session-survives-a-kernel-restart).** The IDE is the only layer that can carry
it: the jar is a field of the kernel instance inside the kernel worker and no `vv-*` op exposes
it, while the preview Service Worker (`ide/public/sw.js`) already sees the request the jar
answers and the response it harvests.

- **Storage rules** are the kernel jar's own: identity is `(name, path)`, a `Path`-less cookie
  takes RFC 6265's default-path (the directory of the request), `Max-Age` beats `Expires`,
  `Max-Age=0` is a delete, and the bounds are 4096 bytes per cookie and 180 per jar
  (`ide/src/vv/session-cookies.ts`).
- **Write-through** on every `Set-Cookie` of a preview response; **restore** is a replay — the
  Service Worker asks the page for the `Cookie` header of the request's path and the kernel
  honours a caller-supplied header and skips its own jar. Nothing is cached on the Service Worker
  side: `CacheStorage` is readable by every project on the origin, so a cookie must not go
  there.
- **Failure mode** is "logged out": a missing, corrupt or unreadable snapshot is an empty jar,
  never a boot error, and the next `Set-Cookie` rewrites the file.
- **Jars stay per project and per port.** Logout (the app's clearing `Set-Cookie`) empties the
  snapshot; "Reset everything" and deleting the project remove it with the project's files.
- **Scope.** Same-origin previews (mode A, the default) restore; the modes that route through the
  persistent bridge port (B and C, `VITE_PREVIEW_ORIGIN` / `VITE_PREVIEW_WILDCARD_DOMAIN`) do not,
  because the page that owns the snapshot is not on that channel.

A session cookie is therefore a secret at rest in OPFS: the trade-off, its precedent (the project
DB and data are already there, and the same-origin preview can read both, D-155/SEC-10) and the
rollback are in D-20261129-a-projects-app-session-survives-a-kernel-restart. Acceptance: `ide/src/vv/session-cookies.test.ts`,
`ide/src/vv/session-snapshots.test.ts`, `pnpm ide:smoke`.

---

## 11. Data & Release Tooling

### 11.1 Entity Explorer (Phase 3)

- Reads from both `db/schema.ts` (via `getTableConfig`) and the live catalog (`pg_catalog`: `format_type`, `pg_get_expr`, `relrowsecurity`, `pg_policies`, plus `pg_index`/`pg_constraint` for indexes, foreign keys and checks — D-195). The dev boot reconcile (D-193/D-195) converges an existing table onto the declaration: missing columns, defaults, checks, foreign keys, indexes, RLS and policies are added, changed same-named constructs are replaced without data loss, and drops stay approval-gated
- **Diffs them** through a pure function: typed drift like *"code says X, DB says Y — reconcile (dev) or apply the release artifact in the release environment"*
- RLS status badges: 🟢 policy defined / 🟡 RLS on, no policy / 🔴 RLS off on scoped table / ⚪ system-only (RLS off, unscoped)
- Reverse lookup: "used by these routes" (from `x-db-tables`/`x-db-columns`)
- Click to jump to `db/schema.ts` or the route file in Monaco

**Status (2026-11-06): implemented, kernel-mediated connection** (D-083, D-097, O-011).
`@facilis.dev/db` exposes `liveSchemaSnapshot` and `diffSchemaSnapshots`; `GET /__facilis/dev/schema`
is the dev-only transport (404 in production, origin-allowlisted) and the Studio renders it in
the `data` activity view, next to the query console (§11.2). The panel builds every request from
a same-origin `/preview/<port>/…` URL carrying the kernel token, which the Studio's Service
Worker routes to the in-VM dev server; a popped-out preview therefore works, and no embedded
iframe is required. The SW persists its per-frame routing in the `vv-config` cache (D-132), so a
preview reload after an idle worker eviction still reaches the tab that served it. Remaining: the
declared half can come from `@facilis.dev/analyze` immediately (a project that is not running), and
preview mode C (wildcard origins, no same-origin SW) needs its own transport. O-011 tracks both.

### 11.2 Query Console + Declarative Views (implemented, D-097/D-098)

The Data Explorer's central pane is a SQL console (`data-query` editor tab); the table list stays
in the `data` activity view on the left.

- **Transport**: `POST /__facilis/dev/query`, through Nitro in the kernel, never SPA → PGlite
  directly. The same-origin dev proxy keeps it working when the app preview is popped out.
- **Read-only by construction**: one statement (SELECT/WITH/VALUES/TABLE), a `READ ONLY`
  transaction, a 5 s statement timeout and an outer LIMIT with a `truncated` flag. A write is
  rejected by the prefix check; a writing function reached from a SELECT is rejected by the
  transaction.
- **Developer mode**: the console runs as the connecting superuser, so RLS is bypassed in the
  preview (SPEC's "superuser (with warning)" mode) and the UI says so. It is developer-only by
  decision (D-20261211-the-query-console-stays-a-developer-tool): no per-user/role mode ships.
- **Create view**: the button validates the SQL, creates (or replaces) the view live, and
  stores one file per view in `db/views/<name>.ts`:
  `defineView({ name, columns, query, permission? })` from `@facilis.dev/db` (§5.2), written through
  the VFS so a generated project keeps it. An optional permission is chosen from the config's
  declared permissions (the endpoint answers `invalid_permission` otherwise) and the file keeps
  the choice; with a permission the dialog says the underlying RLS does not apply. One file per
  view means no import/barrel merge, and the array module `#facilis/db-views` collects them.
  Analysis and the generated module read **one** discovery rule (`isViewDeclarationPath`,
  D-20261213/#350): `db/views.ts` plus every `.ts` module under `db/views/` at any depth, colocated
  tests excluded — so a view under `db/views/reports/` is both analyzed and created.
- **Two permission modes (D-098).** Without `permission` the view keeps D-097's behaviour:
  `security_invoker = true`, it runs as the policy-scoped `facilis_app` a route already runs as,
  and the base tables' RLS/grants are its permissions. With `permission` it is a **definer** view
  (`security_invoker = false`): only the declared permission gates the rows
  (`app.permissions ? '<permission>'`), and the base tables are not consulted. The second mode is
  for table-like resources (statistics, projections) where the developer owns what the SQL
  exposes; the permission gate survives a route that forgot its `permission` but is not a
  boundary against deliberately hostile code (custom GUCs are settable). A plain view would
  bypass RLS — `@facilis.dev/db` proves both the leak and the invoker guarantee.
- **Route declaration (D-157).** A route that reads a view declares the view's **name** in `dbTables`, not its
  base tables: the view is the relation the handler touches, and for a definer view the declared `permission`
  (not the base RLS) is the gate. `@facilis.dev/analyze` parses `defineView` into `ViewFact`s (name, base tables,
  permission, access), so the validator accepts the view name and the usage pass resolves it; the runtime
  guard compares the Drizzle view object's name with the declaration. Base tables stay in the view's own
  metadata, never in the route declaration.
- **Project graph (D-160).** Each view is a `view:<name>` node carrying its invoker/definer mode,
  permission and declared base tables; a route that declares the view in `dbTables` gets a
  `route-view` edge (elevated inside an audited `ctx.sudo`) and the declared base tables
  get `view-base` edges, so "which route uses which view" is visible in the graph. The declaration,
  not the observed AST use, is the source: D-157 makes it verified and enforced at runtime.
- **Provisioning**: dev boot re-applies `db/views/**` after the PGlite reconcile (a broken view
  becomes a boot warning, never a failed boot). In a Postgres deployment, provisioning views
  is part of applying the release artifact — the release environment's/operator's job (D-204) —
  and boot reports `view_ddl_skipped`.
- Results are never persisted and never enter LLM prompts.

### 11.3 Release Preview (Phase 3.5)

Four diff lenses, one engine:

| Lens | Compares | Answers |
|---|---|---|
| Tag ↔ HEAD | generated `planSchema` snapshots from the git tree | The SQL and risk that ship in the next release, no DB (D-158/D-159) |
| Working copy ↔ HEAD | OPFS vs last commit | What am I about to commit? |
| HEAD ↔ origin/main | Local vs remote | What ships on next deploy? |
| origin/main ↔ Tag | Remote vs release ref | What changed since last release? |
| Code ↔ Live DB | `db/schema.ts` vs live catalog | In sync? (dev-only engine: `diffSchemaSnapshots`, D-083) |

**Risk classification per batch:**

- 🟢 Safe: add nullable column, add table, add index, add policy
- 🟡 Careful: non-null without default, add UNIQUE, rename
- 🟠 Destructive: drop column/table, narrow type, tighten RLS
- 🔴 Breaking: drops referenced by routes — the breaking lens, never a plan risk; the panel
  lifts the displayed overall risk when the lens is non-empty (the plan stays the artifact plan)

**Status (2026-11-05; amended to the generated-plan model 2026-11-10, D-158/D-159; implemented
2026-11-20, issue #48).** The schema
lens computes the **tag → HEAD generated plan** with the same pure `planSchema` renderer the
release pipeline runs: it reads `db/schema.ts` and `facilis.config.ts` out of the git tree
(isomorphic-git, no boot, O-008 resolved) and shows the SQL batches plus their risk. The plan uses
**no database access** and **fails closed** where the analyzer cannot resolve a declaration; the CI
artifact for the tag is authoritative, so the preview never presents SQL that will not ship (the
D-086 "never synthesize SQL" premise is superseded). Authored migration files are no longer part of
the project or a lens; the declared schema comes from `@facilis.dev/analyze` facts over the ref sources
(columns as Drizzle property names, policies and RLS flags from the DSL), so a route derived at an
old ref knows method+path only.

### 11.4 Dev-Only Endpoints

| Endpoint | Purpose | Guard |
|---|---|---|
| `GET /__facilis/dev/schema` | Code↔live schema + drift (§11.1, D-083) | 404 in prod, origin allowlist |
| `POST /__facilis/dev/query` | Read-only SQL console (§11.2, D-097) | 404 in prod, origin allowlist, read-only transaction + timeout + LIMIT |
| `POST /__facilis/dev/view` | Create/replace a view, optional declared permission (§11.2, D-097/D-098) | 404 in prod, origin allowlist, view-definition validation, `invalid_permission` for a permission not in `facilis.config.ts` |
| `GET /__facilis/*` | Manifest sections | 404 in prod, origin allowlist |
| `* /__facilis/dev/egress/<target-id>/…` | Dev-only egress bridge for a declared server-side call (D-229) | 404 in prod, IDE origin only, deployment `network.egress` allowlist, method + header allowlists, no redirects, absent from a production build |

The production liveness probe (§6.11) is deliberately not in this table: it is not dev-only.

**No preview-base endpoint (D-237).** The preview base path is repaired by a dev-injected
client (`@facilis.dev/nitro`), not by a route: it adds no endpoint and no surface, so security
invariant 6 is untouched by construction, and nothing about it exists in a production build.

**No log endpoint (D-119).** Logs are not a dev endpoint and have no route: the framework writes
JSON Lines files under `<project>/.facilis/logs/` (or stdout in production), and the IDE's Logs
view reads them through the kernel VFS. Adding a server route that serves log files would turn an
operator artifact into a remotely readable one; it is explicitly out of contract.

---

## 12. Development Phases

Phases 0–4 are implemented, Phase 5 was retired, Phase 6 is in progress and Phase 7+ is the
post-MVP backlog; the open-items table in [`DECISIONS.md`](./DECISIONS.md) lists the still-open items
and [`STATUS.md`](./STATUS.md) is the current-state summary.

| Phase | Goal | Status |
|---|---|---|
| 0 | Feasibility spike (Vivari + Vite/Nitro + PGlite + RLS) | ✅ done; the browser half is scripted in `pnpm ide:smoke` |
| 1 | Core packages (`core`, `db`, `auth`, `nitro`) | ✅ done; `examples/todo-app` is the acceptance app |
| 2 | Studio extension (chat shell, git round-trip, tabs) | ✅ shipped at <https://ide.facilis.dev> (D-077) |
| 3 | Visualizers (project graph, Entity Explorer, Release Preview) | ✅ done (D-083/D-086/D-092); the API Flow is retired (D-095) |
| 4 | AI orchestration + validator + repair loop | ✅ done (D-084/D-100/D-101/D-103); eval corpus and browser matrix open |
| 5 | Headless blocks + i18n + RoleAssignment | ⛔ retired (D-131); no block supply chain ships |
| 6 | Polish + MVP demo | 🟡 template, deployment and demo script done; human rehearsal and the how-to pages open |
| 7+ | Post-MVP backlog | see the open-items table in [`DECISIONS.md`](./DECISIONS.md) |

Acceptance criteria are in §14.

---

## 13. Risks & Mitigations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | **PGlite RLS incomplete** | Kills "unbypassable" guarantee | Phase 0 spike; fallback to `drizzle-policy` only |
| 2 | **Nitro v3 churn** | Build breaks between upgrades | Pin exact version; upgrade deliberately with spike tests |
| 3 | **`defineRouteMeta` in wrapper not scanned** — **confirmed in Phase 0** | No `x-db-tables` in OpenAPI | Framework-owned static pass + OpenAPI facade is **required**; prototype verified in Phase 0, replaced on 2026-11-04 by `@facilis.dev/analyze` facts with a parser injected from `rolldown/utils` (`packages/nitro/src/route-metadata.ts`, §6.9). Any project source edit invalidates the virtual module. |
| 4 | **OpenAPI incomplete** | AI generates wrong code | The analyzer route facts feed `/__facilis/dev/schema` and the OpenAPI facade; the AI reads those facts through its tools |
| 5 | **Vivari memory/CPU limits** | Slow or crashes at ~50 routes | Lazy-load PGlite; measure; document limits |
| 6 | **AI hallucinates unguarded routes** | Security regression | Patch validator rejects before write |
| 7 | **COOP/COEP hosting** | Can't deploy Studio anywhere | Cloudflare/Netlify/Vercel recipes; `coi-serviceworker` fallback |
| 8 | **x-db-tables drift** | Visualizer draws wrong edges | Lint rule: handler imports `db` but no `x-db-tables` → CI fail |
| 9 | **Vivari OPFS write-behind lag** | Uncommitted work lost on crash | Call `vivari.fs.flush()` on `visibilitychange` |
| 10 | **AI over-fetches (PTC tool runtime)** | Token cost explodes | Preloaded context summary; prompt: "aim ≤10k input tokens" |
| 11 | **Role drift between config and DB** | Security hole | `role_permissions` written only by the release artifact's seed; validator rule 16 |
| 12 | **Vite plugin misconfiguration** | `/__facilis/*` unreachable, preview broken | `facilis()` mounts Nitro itself and `enforce: "pre"` delivers the options, so there is no registration order to get wrong (D-034); document in the template README |
| 13 | **In-VM build/prerender budget** | A ~50-route prerender build could exhaust VM memory/CPU | In-process Arm C pass (D-202; #80 spike: a 3-route app builds in 1.0–1.8 s in-VM, the lightest arm); guest memory is unobservable today — host RSS documented (DEV.md §6.2); measured by `pnpm ide:smoke:prerender` (#85): a 50-route full-stack build completes in 17.3 s in-VM with no measurable host-RSS peak |

---

## 14. Acceptance Criteria

### 14.1 Phase 0 (Go/No-Go)

All must pass:

1. Studio runs locally with VFS
2. Starter boots via `vite dev` with `facilis()` (which mounts Nitro)
3. `/_openapi.json` reachable on Vite origin
4. `vivari.fs.writeFile` triggers client HMR and server worker reload
5. `vivari.fs.writeFiles` batch works
6. `isomorphic-git` on VFS commits successfully
7. OPFS mirror restores VFS after reboot
8. PGlite RLS filters rows via `current_setting('app.roles')`
9. `getTableConfig().policies` returns policies
10. `x-db-tables` reaches OpenAPI via `defineAuthorizedHandler` — native scanner fails (Phase 0); verified via the framework AST pass
11. `?format=summary` < 500 tokens
12. `facilis()` mounts Nitro; plugin order in `vite.config.ts` does not matter

**Status (2026-10-28):** the browser half is scripted. `pnpm ide:smoke`
proves items 1-6, 10 and 12 *inside the WebContainer*: boot + preview, client HMR **and**
server handler reload on a VFS write, the framework batch write (`applyPatch`),
isomorphic-git init/status/commit on the VFS, `/_openapi.json` carrying `x-db-tables`, and
`facilis()` mounting Nitro in one `vite dev`. Items 8, 9 and 11 are covered by the
Phase 1 headless suites (`packages/db`, `packages/nitro`). Item 7's *restore* works for the
mirrored tree; writes made after the dev server starts were not mirrored until the fork pin
carried the mirror-priority fix (D-030). Item 6's remote half (A11, PAT clone) stays Phase 2
work because the Studio's git layer is local-only (D-025).

### 14.2 Phase 1

**Status (2026-10-25): met headlessly** except the Vivari/WebContainer half of the first item —
see `examples/todo-app/scripts/verify-headless.sh` and D-015.

- A hand-written todo app runs in Vivari via `vite dev`
- All routes use `defineAuthorizedHandler`
- RLS policies declared with helpers and rendered into the artifact for scoped tables
- Auth tables created, roles seeded from config
- `FACILIS_INITIAL_ADMIN` + `FACILIS_INITIAL_ADMIN_TOKEN` grant `admin` once, to the registration that presents the token (D-150)
- Email verification (D-156): with `auth.verification.enabled` an unverified login answers
  `403 email_unverified`, the single-use link verifies the account, and a pending account is claimed
  by a verified SSO identity
- `/__facilis/health` answers 200 and `/__facilis/dev/schema` reports no drift
- Background jobs: a `server/jobs/**` definition runs in a system context and returns data;
  `ctx.jobs.enqueue` returns an id; a future-`runAt` job is inspectable and cancellable; a
  persisted queue survives a boot; the example app verifies it in
  `examples/todo-app/scripts/verify-headless.sh` (D-107)
- Workflows: a `server/workflows/**` chain of a job and an approval step runs through the tick,
  the approval task is decided through an app-owned authorized route, and the chain continues (or
  fails on rejection); a declared `onReject` step is reached instead of failing; the example app
  ships a purge workflow with a start route (D-135)
- Binary storage: an attachment uploads as multipart (size-limited, `413` over the limit),
  is listed with its parent, downloads through the token-only `GET /api/files/:id?token=…`
  byte-for-byte, and a cross-user attach/delete is `404`; the example app verifies it in
  `examples/todo-app/scripts/verify-headless.sh` (D-116)
- Storage at rest: with `storage.encryption.enabled` the same attachment round-trip holds over
  AES-256-GCM ciphertext streamed through storage (the token-only download decrypts
  byte-for-byte), and a missing or malformed `FACILIS_STORAGE_ENCRYPTION_KEY` warns
  `storage_encryption_key_missing` / `storage_encryption_key_invalid` and degrades only the
  file routes (D-117)

### 14.3 Phase 4 (MVP)

- From blank starter, "make a todo app" produces:
  - Working preview
  - Authenticated routes
  - RLS-enabled tables
  - `x-db-tables` in OpenAPI
  - Passing validator (no errors)
- Total wall time: < 3 minutes
- Total cost (BYO key): < $0.50

### 14.4 Phase 6 (Release)

- Demo reproducible on fresh browser
- One project per tab; opening the same project in a second tab is refused (D-033)
- Release preview shows correct risk classification for a schema drop
- Uncommitted-change reminder fires within 5s of any write
- A new `manager` role added via config + release artifact works end-to-end in < 30s

---

## 15. Open Questions

Resolved and open questions are tracked in the "Open" table of
[`DECISIONS.md`](./DECISIONS.md) (O-001…O-020); the spec no longer keeps a second copy.

---

## Appendix B — `facilis.config.ts` Reference

```typescript
import { defineConfig } from "@facilis.dev/core"

export default defineConfig({
  release: {
    ref: "origin/main",
  },
  db: {
    mode: "pglite",
    tenantColumns: ["tenantId", "tenant_id"],
    ownerColumns: ["ownerId", "owner_id", "userId", "user_id"],
  },
  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },
  auth: {
    permissions: [
      "todos:read",
      "todos:write",
      "users:read",
      "users:manage",
      "admin:*",
    ],
    roles: {
      admin:   ["*"],
      manager: ["todos:read", "todos:write", "users:read"],
      user:    ["todos:read", "todos:write"],
      viewer:  ["todos:read"],
    },
    defaultRole: "user",
    sessionDurationMs: 1000 * 60 * 60 * 24 * 7,
    // Single sign-on (D-120): every key has a default; an empty list = passwords only.
    // The secret VALUES stay in the environment, named here by variable name.
    sso: {
      providers: [],                 // oidc | oauth2 | saml (discriminated union)
      failureRedirect: "/login",     // same-origin path; ?sso_error=<code> is appended
      stateTtlMs: 10 * 60 * 1000,    // login-attempt lifetime
    },
  },
  // Background-job queue (D-107): every key has a default, so the block is optional.
  jobs: {
    maxConcurrent: 2,      // attempts executing at the same time
    maxAttempts: 1,        // total attempts per job; 1 = no retry
    retryDelayMs: 5000,    // base delay of the retry backoff; doubles per attempt
    retryMaxDelayMs: 300000, // ceiling the backoff stops doubling at
    timeoutMs: 30000,      // wall-clock bound of one attempt
    pollIntervalMs: 1000,  // scheduler tick
    persist: true,         // keep the queue in facilis_jobs
    retentionDays: 30,     // delete finished rows older than 30 days; 0 = off
    retentionMaxRows: 1000, // newest N finished rows per table; 0 = off
    retentionSweepMs: 3600000, // retention sweep interval, minimum 1000
  },
  // Workflows (D-135, optional): a chain of job and approval steps advanced by a tick.
  workflows: {
    tickIntervalMs: 1000,  // runner tick, minimum 100
    persist: true,         // keep runs in facilis_workflows (needs a migrated table)
    defaultTaskTtlMs: null, // null = approvals do not expire unless a step sets ttlMs
  },
  // Binary storage (D-116, optional at-rest encryption D-117): every key has a default.
  // The secrets stay in the environment (FACILIS_S3_* / FACILIS_STORAGE_SECRET and, when
  // encryption is on, FACILIS_STORAGE_ENCRYPTION_*), never here.
  storage: {
    driver: "local",       // "local" in dev; "s3" in production
    maxUploadBytes: 5 * 1024 * 1024, // default 10 MiB, hard cap 100 MiB
    tokenTtlSeconds: 300,  // download-token lifetime, max 24 h
    encryption: { enabled: false }, // opt-in AES-256-GCM at rest; false = plaintext (D-117)
    // With driver "s3": bucket + region are required; endpoint/forcePathStyle for R2/MinIO.
  },
  // Operator logging (D-119, optional): every key has a default; the sink is env-owned
  // (FACILIS_LOG_SINK/DIR/MAX_BYTES/KEEP/LEVEL) so a project cannot redirect the trail.
  logging: {
    level: "info",              // debug | info | warn | error
    access: true,               // one access entry per authorized request
    errors: true,               // server-side error entries
    includeUserAgent: false,    // less PII by default
    trustProxy: false,          // only a trusted deploy may set this
  },
  // Route-level prerendering (D-202, optional): an opt-in allowlist of public/static pages.
  // Eligibility is fail-closed (no session-dependent guard, every called API permission: []);
  // a declared but ineligible route fails the build. origin enables canonical + sitemap.xml.
  prerender: {
    routes: ["/", "/about"],       // absolute, param-free page paths from the one route table
    origin: "https://example.com", // optional; omit to skip canonical/sitemap
  },
  // Declared client capability policy (D-20261206, optional): disclosure, never authorization.
  // Every prompting browser API call goes through requestClientCapability from
  // @facilis.dev/core/client with the same reason; a production build fails on undeclared/unknown.
  client: {
    capabilities: [{ kind: "camera", reason: "Scan the QR code in the asset form" }],
  },
  // Dev-only egress bridge (D-229, optional): the backends a server-side fetch may reach in the
  // preview. The declaration is the whitelist, and a production build installs nothing.
  egress: {
    enabled: true,
    targets: [
      {
        id: "billing",
        origin: "https://billing.example.com", // scheme + host + port only, http(s)
        methods: ["GET", "POST"],
        headers: ["accept", "content-type", "authorization"],
      },
    ],
  },
  // Optional: Nitro options, passed through unchanged. Facilis supplies the framework
  // defaults (`serverDir: "./server"`, `experimental.openAPI: true`) underneath, so
  // declare only what you change. The IDE template, for example, needs the in-VM runner:
  nitro: { devServer: { runner: "self" } },
})
```

---

## Appendix C — Starter Route Reference

```typescript
// server/routes/api/todos/index.post.ts
import { z } from "@facilis.dev/core/zod"
import { defineAuthorizedHandler } from "@facilis.dev/core"
import { todos } from "~/db/schema"

export default defineAuthorizedHandler(
  {
    permission: "todos:write",
    body: z.object({
      title: z.string().min(1),
      dueDate: z.string().datetime().optional(),
    }),
    dbTables: ["todos"],
    dbColumns: ["todos.title", "todos.dueDate", "todos.tenantId", "todos.ownerId"],
    description: "Create a todo for the current user.",
  },
  async (event, { body, auth, db }) => {
    const [row] = await db.insert(todos).values({
      ...body,
      ownerId: auth.userId,
    }).returning()
    return row
  },
)
```

**Nitro v3 has no auto-imports.** Route files must import every helper explicitly (`defineHandler`, `defineRouteMeta`, `HTTPError`, … from `"nitro"`). `defineAuthorizedHandler` is imported from `@facilis.dev/core` and re-exports the types route authors need.

---

## Appendix D — Roles Quickstart

### Step 1 — Declare roles and permissions in `facilis.config.ts`

```typescript
auth: {
  permissions: ["todos:read", "todos:write", "users:manage"],
  roles: {
    admin:   ["*"],
    manager: ["todos:read", "todos:write"],
    user:    ["todos:read"],
  },
  defaultRole: "user",
}
```

### Step 2 — Re-export auth tables in `db/schema.ts`

```typescript
export * from "@facilis.dev/auth/db"
export * from "./todos"
export * from "./documents"
```

### Step 3 — Generate the release artifact

There is no migration file to write. Commit `db/schema.ts` and `facilis.config.ts`, tag the release,
and let the release pipeline generate the artifact from the previous tag and this one (D-158).
Applying the artifact to a database is the release environment's/operator's job: the framework
ships no deploy applier (D-204).

The artifact carries `CREATE TABLE roles`, `CREATE TABLE role_permissions`, `CREATE TABLE user_roles`, the RLS wiring (D-136: `sessions`/`user_roles` are app-scoped with an `EXISTS` policy over `users`; `roles`/`role_permissions` stay system-only), **and** the seed from your config: the DDL and the seed are rendered by the framework, never authored by a person or the AI.

### Step 4 — Set the initial admin (once, in `.env`)

```bash
FACILIS_INITIAL_ADMIN=founder@azienda.it
FACILIS_INITIAL_ADMIN_TOKEN=<one-time secret>
```

The registration that presents the token gets the `admin` role (one-time; D-150). The email alone
is not a credential, so knowing the address is not enough to become admin.

**Email verification (D-156, optional).** With `auth.verification.enabled` the registration sends a
single-use link. The framework never ships an SMTP client: the deployment sets
`FACILIS_EMAIL_WEBHOOK_URL` (the app POSTs `{ to, subject, text }`) and optionally
`FACILIS_EMAIL_WEBHOOK_TOKEN` (Bearer). In `development`/`test` without a webhook the account is
verified immediately, so demos and the IDE smoke run need no mailbox; production without the webhook
leaves the account pending and logs the delivery failure.

### Step 5 — Protect routes and tables

**In routes:** `defineAuthorizedHandler({ permission: "todos:write", ... })`.

**In RLS policies:** reference `current_setting('app.roles')::jsonb ? 'admin'` for role-based row filtering.

**Assign additional roles:** via `POST /api/users/:id/roles` (permission `users:manage`).

---

## Appendix E — Vite + Nitro Quick Reference

### `vite.config.ts`

```typescript
import { facilis } from "@facilis.dev/vite"

export default facilis()
```

The project names one plugin (§5.13): `facilis()` from `@facilis.dev/vite` composes the
Tailwind v4 layer, the framework's Nitro mount and React. It mounts Nitro and reads the project's Nitro options from the optional `nitro` section
of `facilis.config.ts` (Appendix B). The framework supplies `serverDir: "./server"` and
`experimental.openAPI: true`; a project overrides only what it changes. There is no
`nitro.config.ts`.

`facilis()` also runs the opt-in prerender build pass and serves its HTML in dev (D-202,
§5.6); the allowlist is the `prerender` section of `facilis.config.ts`. The static template
(no `facilis.config.ts`) declares the same allowlist as a plugin option in `vite.config.ts` —
`prerender({ routes: ["/", "/about"] })` from the build-time-only framework entry
(D-168/D-202).

### `package.json`

```json
{
  "scripts": {
    "dev": "vite dev",
    "build": "vite build",
    "preview": "vite preview"
  }
}
```

### Where things live

| Concern | File / Directory |
|---|---|
| Vite plugins | `vite.config.ts` |
| Nitro options | `facilis.config.ts` (`nitro` section; framework defaults underneath) |
| Server routes | `server/routes/` |
| Facilis config | `facilis.config.ts` (repo root) |
| Drizzle schema | `db/schema.ts` |
| React app | `src/` |
| Prerender allowlist | `facilis.config.ts` (`prerender` section) or `vite.config.ts` (static template) |

**Remember:** `vite dev` is the only dev command. `nitro dev` does not support the Vite builder.

---

## Appendix F — Glossary

| Term | Meaning |
|---|---|
| **VFS** | Virtual File System inside Vivari's FS Worker; the authoritative filesystem |
| **OPFS** | Origin Private File System; browser API used by Vivari as write-behind mirror |
| **Vite** | The dev server. Serves client with HMR, hosts Nitro as a plugin. |
| **Nitro plugin** | Runs inside Vite. Serves API routes, OpenAPI, and server code in an isolated worker. |
| **Analyzer** | `@facilis.dev/analyze` — the AST fact model that is the source of static project data |
| **Block** | Retired (D-131); the block slot is reserved and always empty |
| **Scoped table** | A Drizzle table with a column matching `tenantColumns` or `ownerColumns` |
| **RLS** | Row-Level Security — Postgres feature filtering rows by policy |
| **App role** | A role name defined in `facilis.config.ts` (`admin`, `manager`, …) |
| **Permission** | An atomic capability (`todos:read`, `users:manage`) declared in config |
| **Session var** | `SET LOCAL app.*` value set per request, read by RLS policies |
| **Risk class** | Classification of migration statements: safe, careful, destructive, breaking |
| **Model A / Model B** | Retired AI context strategies (one-shot preload vs tool-use loop); the PTC tool runtime is the only mode (D-101/D-103) |
| **Patch** | A set of `FilePatch` entries returned by the AI, validated before writing |

---

**End of specification.**

This document is the contract. Every downstream artifact — the AI prompt, the visualizer, the release preview, the block manifests — derives from these types and rules. Lock this file, and the implementation is mechanical.

**Version history:**

- v1.2 — Renamed to **Facilis**. Corrected runtime: Nitro v3 as Vite plugin, `vite dev` single entry point, updated starter layout, new §10.6, Appendix E.
- v1.1 — Roles clarified: definition/assignment lifecycle (§8.4), app roles only, `FACILIS_INITIAL_ADMIN`.
- v1.0 — Design complete. Phase 0 ready.
