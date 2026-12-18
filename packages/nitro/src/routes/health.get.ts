import { defineHandler } from "nitro";

import { guardDevRequest } from "../runtime/http-guard.ts";
import { jsonResult, toResponse } from "../runtime/http.ts";
import { getRevisionSnapshot } from "../runtime/revision-service.ts";
import { bootedAt } from "../runtime/state.ts";

/**
 * GET /__facilis/health — dev-only liveness probe for the headless gates (SPEC §6.3/§6.7).
 *
 * Reaching this handler already means the Nitro worker is up; `status` stays "ok"
 * and the revision feeds the cheap freshness poll the Studio and the write path use. A
 * deployed app uses the minimal /__facilis/probe instead (SPEC §6.11).
 */
export default defineHandler(async (event) => {
  const guard = guardDevRequest(event.req.headers);
  if (guard) return toResponse(guard);

  const snapshot = await getRevisionSnapshot();
  return toResponse(
    jsonResult(
      200,
      { status: "ok", bootedAt, revision: snapshot.revision },
      { "cache-control": "no-cache" },
    ),
  );
});
