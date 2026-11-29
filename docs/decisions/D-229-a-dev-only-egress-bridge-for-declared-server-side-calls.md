# D-229 — A dev-only egress bridge for declared server-side calls
**Status:** accepted (2026-11-29)

**Context.** A generated project's server code (Nitro routes, jobs) calls an external backend that
sends no CORS headers. Deployed, that is an ordinary server-side fetch: Node makes the request and
CORS does not exist. In the IDE preview it fails, because the "server" runs inside the WebContainer
and its outbound fetch is a browser fetch in `cors` mode
(`vendor/vivari/packages/core/src/workers/fetcher-worker.ts`), and the preview Service Worker
deliberately ignores cross-origin requests (`ide/public/sw.js`). A `server.proxy` in the project
does not help: that proxy also runs in the VM and egresses through the same fetcher. So the
integration works after deploy and cannot be exercised in the IDE, and no code declares which hosts
a project may reach. Static templates are out of scope: no server, no server-side calls.

**Decision.** Declare the egress, then bridge it in development only.

- **The declaration is the whitelist.** `facilis.config.ts` gains an `egress` section:
  `enabled` (default `false`) and `targets[]`, each target `{ id, origin, methods?, headers? }`.
  It is build-time config, neither `runtime` nor `public` (D-224): it decides what the dev-only
  bridge may do, and it is not a value a deployment overrides at boot. The schema (Zod, strict)
  rejects unknown keys, a target without an origin, an origin that is not scheme + host + optional
  port, duplicate ids or origins, and `cookie`/`set-cookie`/hop-by-hop headers in a target's
  forwarded list. Methods and headers default to `["GET", "HEAD"]` and
  `["accept", "content-type"]`, so every writable method is an explicit opt-in.
- **The adapter is dev-only and lives in the app's realm.** `@facilis.dev/nitro` registers a Nitro
  runtime plugin **only when `nitro.options.dev === true`**. At boot the plugin reads the validated
  section from `#facilis/config` and, when enabled, wraps the process's `globalThis.fetch`: an
  absolute http(s) URL whose origin matches a declared target and whose method is allowed is
  rewritten to `<ide-origin>/__facilis/dev/egress/<target-id>/<path+query>`, preserving the
  method, the declared request headers, the streaming body and the abort signal. Every other call —
  an undeclared origin, a disallowed method, a relative URL, no IDE origin — goes to the original
  fetch untouched, so it behaves exactly as it does today. A runtime plugin is what makes the patch
  reach the handlers: under Vite's default `node-worker` env runner the app runs in a separate
  realm, and a patch installed in the Vite process would miss it.
- **Build mode contains no adapter.** The plugin file is only added to the Nitro plugin list on the
  dev branch, so a production build never imports it; the marker `__facilisEgressBridge` is
  asserted absent from the built artifact, and `node .output/server/index.mjs` makes the call
  directly, as deployed. With egress enabled but no IDE origin in the environment (a plain
  `pnpm dev` outside the IDE) the bridge is not installed and one actionable line says so.
- **The IDE origin arrives through the existing manifest seam.** The IDE adds
  `FACILIS_IDE_ORIGIN=<its own origin>` to the run manifest it sends to the kernel
  (`vv-register-project` / `vv-create-project`). `registerProject` spreads the manifest into the
  project record and the run shell merges `p.env`
  (`kernel-worker.ts`, `Object.assign(env, p.env)`), so the dev-server process has it in
  `process.env` with no vendor change. The bridge URL carries the IDE origin because the fetcher
  worker is same-origin with it, so the hop needs no CORS at all; the caller bounding of D-208 is
  still applied by the handler.
- **The IDE host bridge shares the git proxy's contract.** `ide/egress-proxy/handler.mjs` plus a
  dev-only Vite middleware (`ide/vite.egress-proxy.ts`) shaped exactly like
  `ide/git-proxy/handler.mjs`/`ide/vite.git-proxy.ts`: stateless, storage-free, streaming in both
  directions and never buffering a body, no header or body values in any log, an exact target-id →
  origin map, a method allowlist and a header allowlist (a `cookie` never crosses, `set-cookie`
  never comes back), source-origin bounding with per-origin CORS echo (never `*`), `redirect:
  "manual"` so a redirect is never followed (a same-origin one is passed back through the bridge,
  an off-origin one is an explicit 502 plus one static log line), and an opaque 502 on upstream
  failure.
- **The deployment gate is the operator's boundary.** The IDE deployment config gains
  `network.egress: { enabled, targets: [{ id, origin }] }`, disabled by default in both profiles and
  never enabled by a managed build's defaults (mirroring `projects.gitProxy`). The middleware
  resolves the target id in the path against this map; a project target the deployment did not
  approve is a 404 with one actionable line, never an opaque CORS failure. With the gate disabled
  the open profile still mounts the namespace so it answers 404 rather than the SPA's
  `index.html`; a managed build with the gate disabled mounts nothing.

**Rejected.** A Nitro route or `server.proxy` inside the generated project — it runs in the VM and
hits the same CORS wall. A production proxy route — deployed Node already works, and it would add
SSRF and authentication surface. An explicit `serverFetch()` helper — it works and needs no
patching, but every call site must change; kept as the fallback if a transparent adapter is ever
rejected. Service-Worker interception of cross-origin requests — a second permanent divergence in a
file synced with upstream (D-132). A `runtime`/`public` section (D-224) — the switch must be inert
in a deployed build and is not a deployment value.

**Consequences.** A generated project that needs an integration in the preview declares the host,
the methods and the headers; the same code then works deployed with no conditional. The bridge adds
no authority the project's own code does not already have in the developer's browser: it removes
CORS, not authentication, and the deployment allowlist is what a managed operator controls. A
project that declares a method or header the handler does not allow sees the request refused, not
silently widened. Out of scope: WebSocket upgrade, proxying undeclared hosts, any production proxy
for browser calls, and static templates.

**Verification.** Config-schema tests (defaults, unknown keys, missing/invalid origin, duplicate
ids/origins, forbidden headers, unknown methods); the adapter's rewrite table and header/method
filters; install tests for streaming, abort propagation, deployed parity and idempotency; a
production-absence assertion on the built artifact; the handler's caller bounding, allowlists,
redirect policy, streaming and no-value-logging; the deployment gate's resolution and validation;
and the manifest env seam. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` green;
`pnpm ide:smoke` covers the preview path.
