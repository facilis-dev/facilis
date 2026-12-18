import { describe, expect, it, vi } from "vitest";

import { fetchRevision, HEALTH_PATH } from "./health-client";
import { previewBaseUrl } from "./preview-base-url";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("previewBaseUrl", () => {
  it("strips the trailing slash so the endpoint path never doubles it", () => {
    expect(previewBaseUrl("http://127.0.0.1:5199/preview/3000/")).toBe(
      "http://127.0.0.1:5199/preview/3000",
    );
  });

  it("returns an empty base for a blank source", () => {
    expect(previewBaseUrl("   ")).toBe("");
  });

  it("drops the kernel token and any route suffix", () => {
    expect(previewBaseUrl("http://127.0.0.1:5199/preview/3000/?__vv_kernel=abc123")).toBe(
      "http://127.0.0.1:5199/preview/3000",
    );
    expect(previewBaseUrl("http://127.0.0.1:5199/preview/3000/?t=1#/x")).toBe(
      "http://127.0.0.1:5199/preview/3000",
    );
  });
});

describe("fetchRevision", () => {
  it("polls the health endpoint", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ status: "ok", bootedAt: "x", revision: "abc" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchRevision("http://127.0.0.1:5199/preview/3000/?__vv_kernel=abc");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:5199/preview/3000" + HEALTH_PATH,
      expect.anything(),
    );
    expect(result).toEqual({ ok: true, revision: "abc" });
  });

  it("reports a network failure without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connection refused");
      }),
    );
    expect(await fetchRevision("http://127.0.0.1:5199/preview/3000")).toEqual({
      ok: false,
      status: 0,
      error: "connection refused",
    });
  });

  it("reports a missing or empty revision", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ status: "ok", revision: "" })));
    expect(await fetchRevision("")).toEqual({
      ok: false,
      status: 200,
      error: "invalid revision body",
    });
  });
});
