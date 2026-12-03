# D-20261203-classify-client-network-targets-instead-of-requiring-the-api-transport — Classify client network targets instead of requiring the api() transport
**Status:** accepted (2026-12-03)

**Context.** The client pass sanctioned exactly one transport: `api()` from `src/lib/api.ts`
(the conventional default), and every other network call in `src/**` was a `client-transport`
error. The rule existed because the IDE preview served the app under `/preview/<port>/`, so a
raw `fetch("/api/todos")` resolved against the IDE origin and left the preview. D-237 removed
that premise: a serve-only shim rewrites same-origin root-relative URLs before they leave the
document, and deployed the same path is already correct. A page that never imports
`src/lib/api.ts` — the common case for AI-written pages — is therefore correct, yet the
analyzer still painted it red. The same rule also hid the riskier call: `fetch("https://api.example.com/x")`
was read as the path segments `["https:", "api.example.com", "x"]`, matched no route and
produced no diagnostic, so a page's dependency on an outside origin was invisible.

**Decision.** Classify the target of every network call instead of banning the call. The
classifier reads the URL argument of `fetch`, `axios`, `ky` and `got` (member calls included)
and yields exactly one of three outcomes.

- **Internal:** a root-relative literal (`/api/...`), a path whose leading segment is the
  preview base (`/preview/<digits>`) or `import.meta.env.BASE_URL`, an inline
  `new URL("/api/x", location.origin)`, or today's static-prefix/template rules (one-hop path
  builder included). The known base prefix is stripped and the remainder is matched against
  the route templates, producing the `RouteCallFact` and the page→route edge. No
  `client-transport`, no unknown.
- **External:** an absolute `http(s)://` URL, a protocol-relative `//host` URL, or any literal
  origin other than the page origin. The call becomes a `PageFact.externalCalls` entry
  (`origin`, `method`, `expression`, `source`) and one page→external graph edge labelled with
  the origin, drawn from the page node to `external:<origin>`. It is a recorded fact, not a
  finding: no diagnostic, no severity, no allowlist, and no page→route edge.
- **Dynamic:** a `Request`/`URL` object that is not the inline literal form, a variable, or a
  call result with no static prefix. Today's `page-path-static` unknown applies; no edge and
  no external fact are produced. The analyzer never guesses an origin.

The analyzer no longer applies a default transport: `AnalyzeInput.transport` is optional and,
when absent, nothing is resolved or excluded. When present, the transport module stays out of
the page facts because its call sites already carry the edge. The IDE passes the conventional
`src/lib/api.ts` / `api` spec explicitly at its worker boundary, so existing projects keep
their page→route edges; a project with a different helper is a follow-up because the project
config has no transport seam yet. `PageFact.externalCalls`, the `external` node kind and the
`page-external` edge kind are new contract surface; the IDE's exhaustive maps, filters, legend,
rail, search and accessibility test ids move with them, with English and Italian keys.

**Rejected.** *Keep `client-transport` and allowlist native `fetch`* — `fetch` would stay
valid only in the transport module, so every raw call site remains an error, contradicting
D-237 and leaving AI-written pages failing. *Read every string as a path and drop the transport
rule without classifying* — internal and external calls become indistinguishable, and
`https://...` would be matched against route templates. *Infer external calls at runtime from
the preview network log* — it covers only paths exercised in the IDE, is invisible in CI, and
comes too late for the AI write gate. *Show the external host as a badge on the page card
instead of a graph node* — no new node kind, but it cannot show which origin is reached; the
outgoing arrow is the point. *Keep a default transport inside the analyzer* — it would resolve
a module the project may not use and hide the module from page facts without an explicit
choice. *Read `XMLHttpRequest#open` now* — the URL lives in a later method call and needs a
small local dataflow; the constructor with no URL argument stays dynamic, as today.

**Consequences.** Native `fetch` is valid in any page: a project can be green without
`src/lib/api.ts`. A page's external dependency is visible in the facts and in the graph
instead of disappearing. Unreadable targets still warn (never fail closed silently), and an
external origin is deliberately not blocked: the analyzer records facts, it does not authorize
requests. The transport spec remains available for projects that route through a helper. Out of
scope, tracked as follow-ups: `XMLHttpRequest#open` binding, `EventSource`, `WebSocket`,
`navigator.sendBeacon`, Service Worker calls, request body/header analysis, `defineApiPath`,
and a project-level transport configuration.

**Verification.** `packages/analyze/src/passes/clients.test.ts` covers the fixture transition
(bare `fetch` is now an internal consumer, not a violation) and the classifier cases: internal
literal with and without a preview base, `appBasePath()` and `import.meta.env.BASE_URL` bases,
template with a dynamic tail, inline `new URL`, literal `POST`, absolute / protocol-relative /
cross-origin external targets with zero diagnostics, and dynamic variables, `Request`, `URL`
and partial URLs; `axios`, `ky` and `got` targets; optional transport (absent = the module is
scanned, present = it is excluded). `analyze.test.ts` and `prerender.test.ts` pass the
conventional transport explicitly, and `graph-external.test.ts` pins the node and edge ids,
labels, dedupe and deterministic order. The IDE suite covers the exhaustive kind/edge maps,
i18n parity, rail, search and accessibility ids. `pnpm lint`, `pnpm typecheck`, `pnpm test`
and `pnpm build` are green.
