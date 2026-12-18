import { defineHandler } from "nitro";

import { jsonResult, toResponse } from "../runtime/http.ts";

/**
 * GET /__facilis/probe — minimal liveness probe for a deployed app (SPEC §6.11,
 * D-20261218-framework-probe-and-openapi-path).
 *
 * Mounted in every environment like telemetry and deliberately touches no database,
 * file or secret: reaching the handler means the Nitro worker answers. The richer
 * dev-only liveness probe stays at /__facilis/health (404 in production).
 */
export default defineHandler(async () => {
  return toResponse(jsonResult(200, { status: "ok" }, { "cache-control": "no-store" }));
});
