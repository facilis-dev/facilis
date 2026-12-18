# D-20261218-dependency-refresh — Dependency refresh

**Status:** accepted (2026-12-18)

**Context.** The workspace and the four example apps had drifted several releases behind the
registry, including Vite 8.3.5, Rolldown 1.2.15, Nitro 3.0.260903-beta, PGlite 0.5.11,
oxc-parser 0.157.0, Monaco 0.55.1 and the server OpenTelemetry 3.1.x line. The refresh also
crossed several majors: React Flow 13, Ignore 7, unplugin-icons 24, web-vitals 6 and
@babel/core 8.1.

**Decision.**

- Refresh the workspace and example manifests to the current registry releases, keeping the
  repository's exact-pin convention for runtime dependencies and the catalog for shared
  tooling. Vite moves to 8.4.4 and Rolldown to 1.5.1; the generated project's wasm binding
  range moves to `~1.5.0` and its fullstack manifest pins Rolldown 1.5.1. Nitro moves to
  3.0.261211-rc, with its exact peer pin updated alongside it.
- Keep the browser OpenTelemetry line at sdk-trace-web 2.12.1 / API 1.9.0 / instrumentation
  0.217.0 (D-209). No web SDK 3.x exists, so the RUM package cannot take the server's 3.2.0
  SDK line without a peer conflict. The server OpenTelemetry line moves to SDK 3.2.0 and
  instrumentation 0.303.0. Nitro's test-only instrumentation-fetch stays at 0.217.0 so the
  trace-correlation gate exercises the exact instrumentation RUM registers in the browser.
- Move the Node type surface to 26.6.12. Node 26 types initially failed the read-only
  vendor/vivari `OutputStream` interface; the fork fixed it (kele23/vivari#8) and the pin
  moved with it (D-20261218-vendor-pin-v1-14-1-and-node-26-types), so the type gate keeps
  the runtime's real API surface instead of an older type line.
- Follow the Monaco 0.58 module layout: the language-service namespaces moved from
  `monaco.languages.typescript` to the top-level `monaco.typescript`, and worker entries
  resolve through the package's exports map without the legacy `esm/vs` prefix. The IDE
  and the IntelliSense gate use the new namespaces and paths.
- Accept PGlite 0.6's rollback semantics: a transaction aborted by an RLS denial now rejects
  when the scope wrapper tries to commit. The job-store denial test asserts the wrapper
  rejection instead of swallowing it inside the transaction.

**Consequences.** `pnpm-lock.yaml` carries the new resolution graph and the examples ship
the same Vite version as the framework and IDE templates. The web RUM dependency surface
remains independent until a 3.x web SDK release can collapse it; D-209 is the place to
record that future migration. Nitro's test instrumentation remains deliberately at 0.217.0
for the reason above; the Node types follow the fork's Node 26 fix.

**Verification.**

```
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm ide:smoke
```

All passed on 2026-12-18; the IDE smoke covers Vite 8.4.4 + Rolldown 1.5.1 in the
WebContainer and the Monaco 0.58 TypeScript worker.

Written by an AI agent on behalf of @kele23
