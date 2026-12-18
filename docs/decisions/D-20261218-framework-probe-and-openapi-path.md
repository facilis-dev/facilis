# D-20261218-framework-probe-and-openapi-path — Framework probe and OpenAPI path
**Status:** accepted (2026-12-18)

Nitro's native OpenAPI document lived on `/_facilis/openapi.json`, a single-underscore path outside the reserved `/__facilis/**` control plane, so the analyzer needed a second exact-path exception to keep app routes off it. The only framework liveness endpoint, `/__facilis/health`, is dev-only (404 in production), so a deployed app had no probe of its own.

**Decision.**

- The native OpenAPI document moves to `/__facilis/openapi.json`. The public, AST-augmented facade stays on `/_openapi.json` (SPEC §6.9); only the internal native route changes namespace and is now reserved by the `/__facilis` prefix, removing the exact-path entry from D-215.
- `GET /__facilis/probe` becomes the production liveness probe (SPEC §6.11): mounted in every environment like telemetry, unauthenticated, answering `200 { "status": "ok" }` with `cache-control: no-store` while the Nitro worker answers. It reads no database, file, secret or revision and is not a readiness probe.
- `/__facilis/health` stays the dev-only liveness probe (SPEC §6.3, 404 in production) used by the headless gates; its payload (`status`, `bootedAt`, `revision`) is unchanged.

**Consequences.** The native-route constant, the facade's warning and tests, the reserved-path guard, the example verification script and the SPEC/AI-validation text move with the path. A deployed app now exposes one framework-owned unauthenticated read route whose only content is its own liveness status. Whether the manifest endpoint should be replaced by analyzer facts is a separate decision and is not settled here.

Written by an AI agent on behalf of @kele23
