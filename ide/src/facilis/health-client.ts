// Client for the dev-only /__facilis/health liveness endpoint. The revision it returns is
// the cheap freshness signal the data explorer and the write path poll; the analyzer owns
// every project fact a panel displays.
//
// The function is deliberately throw-free, like the other dev clients: an unreachable or
// booting project comes back as ok:false and the caller keeps rendering.

import { previewBaseUrl } from "./preview-base-url";

export const HEALTH_PATH = "/__facilis/health";

export type RevisionResult =
  | { ok: true; revision: string }
  | { ok: false; status: number; error: string };

function endpoint(baseUrl: string, path: string): string {
  const base = previewBaseUrl(baseUrl);
  return base.length === 0 ? path : base + path;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Poll the framework revision (SPEC §6.6: every 2s while visible, plus on visibilitychange).
 * Never throws: a booting or unreachable project returns ok:false with the reason.
 */
export async function fetchRevision(
  baseUrl: string,
  options: { signal?: AbortSignal } = {},
): Promise<RevisionResult> {
  try {
    const response = await fetch(endpoint(baseUrl, HEALTH_PATH), { signal: options.signal });
    if (response.status !== 200)
      return { ok: false, status: response.status, error: "HTTP " + response.status };
    const body: unknown = await response.json().catch(() => null);
    if (!isRecord(body) || typeof body["revision"] !== "string" || body["revision"].length === 0)
      return { ok: false, status: response.status, error: "invalid revision body" };
    return { ok: true, revision: body["revision"] };
  } catch (error) {
    return { ok: false, status: 0, error: errorText(error) };
  }
}
