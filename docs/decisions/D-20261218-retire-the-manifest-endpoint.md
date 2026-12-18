# D-20261218-retire-the-manifest-endpoint — Retire the manifest endpoint
**Status:** accepted (2026-12-18)

D-092 made `@facilis.dev/analyze` the source of truth for the project's static facts. The dev-only `/__facilis/manifest` endpoint remained as a runtime projection assembled from the bootstrap config, analyzer-derived route metadata, the code schema snapshot, locale catalogues, framework versions and boot warnings. Its static sections duplicated what the analyzer already knew, while the IDE panels and the AI validator still fetched it over HTTP and degraded whenever the preview was not running. The only uniquely runtime data was the boot warning list, which the IDE never rendered and which was not written to the operator log.

**Decision.**

- Retire `/__facilis/manifest` and `/__facilis/manifest/revision`. The analyzer owns every static project fact the Studio shows: Data Explorer "used by" rows, the Release Preview working-copy route metadata, the query console's declared permissions, the AI validator's locale catalogue and the chat prompt's project facts.
- Remove the PTC `get_manifest` tool; the existing analyzer-backed `get_schema`, `get_routes`, `get_config` and file tools remain.
- Boot and runtime warnings are operator log lines: every push to the process warning list goes through the configured logging pipeline (with the logging setup warnings emitted once logging exists). They are no longer part of any HTTP response.
- Remove the Nitro manifest handlers, the manifest service/data/response/section helpers and the core manifest builder/summary/section contract. Shared project types (route metadata, block manifests, locale catalogues, the runtime warning shape) move to `packages/core/src/project-types.ts`; the framework-version virtual exports die with the manifest.
- `/__facilis/health` stays the dev-only liveness probe and keeps returning the cheap framework revision; the data explorer poll and the write path keep using it. The production liveness probe is separate (see D-20261218-framework-probe-and-openapi-path when that lands).

**Consequences.** `FacilisManifest`, `buildManifest`, `summarizeManifest` and the manifest route constants leave the public packages (0.x contract). SPEC §6, the dev-only endpoint tables, the example verification script and the smoke helpers no longer assert a manifest. A broken boot degrades the same way as before but its warnings are diagnosed in the log (code plus message), not in a manifest payload.

Written by an AI agent on behalf of @kele23
