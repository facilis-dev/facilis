# D-237 — A dev-injected preview base-path shim for raw client calls
**Status:** accepted (2026-11-29)

**Context.** The IDE serves a project under `/preview/<port>/`. App code that writes the
production path — `fetch("/api/todos")`, axios and plain XHR, `EventSource`, a third-party
SDK — resolves it against the IDE origin, so the request leaves the preview and hits the IDE
host instead of the app; after deploy the same code is correct. The template's `api()` helper
compensates by prefixing `appBasePath()` (`examples/*/src/lib/api.ts`, `app-base.ts`), but that
covers only the call sites that opt in: AI-written pages and SDK calls are the common case.
The preview Service Worker routes a root-absolute *module* request from a controlled preview
frame into the VM (D-132), which is what makes Vite's client work; app data calls had no
equivalent at the framework level, and relying on the SW for them would tie the app's URLs to
browser infrastructure that does not exist in a plain `vite dev`.

**Decision.** Inject a dev-only client that makes the URL correct at the caller, plus one pure
rule both the client and the tests agree on.

- **The rule is pure.** `packages/nitro/src/preview-base-path.ts` derives the base from a
  pathname (`/preview/<digits>`, the same rule the template's `appBasePath()` implements) and
  decides the rewrite: only a same-origin, root-relative URL that is *not* already under a
  preview base (this tab's or another's, so an `api()` call and a shimmed call never
  double-prefix) and *not* framework/dev-internal (`/__facilis/*`, `/@vite/*`, `/@id/*`,
  `/@fs/*`, `/node_modules/*`). `//host/x` and `/\host/x` are protocol-relative to the URL
  parser and stay untouched. Query and hash travel with the path. Table-driven unit tests.
- **The injection reuses the D-200 seam.** `facilisPreviewBase()` (`vite-preview-base.ts`) rides
  in `facilis()` with `apply: "serve"` + `transformIndexHtml` at head-prepend, so the script
  runs before the app's module scripts and the first request already carries the base. The
  script (`preview-base-client.ts`) is plain JS in a string, dependency-free and idempotent: it
  embeds `PREVIEW_BASE_PATH_PATTERN` from the pure module rather than restating the regex, and
  the test runs the REAL source string against the same table (the D-200 pattern).
- **Semantics are preserved.** `fetch` returns the original promise, never reads a body and
  keeps streaming, abort and credentials; `Request`/`URL` inputs are reconstructed with
  `new Request(url, request)` so method, headers, body and an abort-following signal survive;
  `XMLHttpRequest#open` rewrites only its URL argument (the `open`/`send` split is untouched, so
  a body and a timeout still behave as written); `EventSource` is wrapped without losing its
  statics. A call that is not rewritten passes the caller's input and init through by identity,
  so deployed parity is testable rather than inferred.
- **Ordering with D-200 is pinned.** The metrics client is enabled later, so it wraps this shim;
  it records the app-relative route the caller wrote while the request on the wire is prefixed.
  A test installs both real source strings in one sandbox and asserts the native call and the
  recorded sample.
- **Inert everywhere else.** At `/` the script derives an empty base and wraps nothing, so a
  plain `pnpm dev` behaves exactly like the deployed app; `FACILIS_PREVIEW_BASE=0` removes the
  injection without touching project code; a production build contains neither the script nor
  the marker (grepped artifact), and the shim adds no endpoint at all — security invariant 6 is
  untouched, not merely satisfied.

**Rejected.** `<base href>` in the preview HTML — it does not change root-relative URL
resolution, so it solves nothing. Service-Worker rewriting of same-origin root-relative
requests — more complete, but it forces a second permanent divergence in a file synced with
upstream (`ide/public/sw.js`, D-132) and rewrites assets and links too. A production route or
proxy — the shim exists only for the preview; deployed the URL is already right, and a route
would add surface for nothing. Rewriting absolute URL *strings* — an explicit
`http://host/...` names the origin and is left alone; a `URL`/`Request` object has no
root-relative distinction, so a same-origin one is rewritten by its pathname.

**Consequences.** A generated project's raw call sites work in the preview with no code change,
and the same code calls the same URL in production. The shim is a development affordance, not a
contract: app code is still written against production paths, and the template keeps
`api()`/`appBasePath()` as the typed wrapper and the router basename. Out of scope:
Service-Worker rewriting (D-132), `<base href>`, and Web Workers — the shim lives in the
document, so a request issued from a Worker keeps its literal URL.

**Verification.** Table-driven tests for the pure rule (base derivation, app paths, query/hash,
double-prefix, every internal prefix, protocol-relative and cross-origin URLs) and for the
injected source (parity with the same table, URL/Request inputs with method, body and abort,
XHR, EventSource statics, init identity on pass-through, re-injection, the D-200 ordering case);
plugin tests for serve-only injection, the production-grep absence and `FACILIS_PREVIEW_BASE=0`;
`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` green; `pnpm ide:smoke` asserts a raw
`fetch("/api/todos")` issued from the preview document reaches the app.
