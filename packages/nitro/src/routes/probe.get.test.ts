import type { H3Event } from "nitro";
import { describe, expect, it } from "vitest";

import handler from "./probe.get.ts";

describe("probe route", () => {
  it("answers a minimal liveness status", async () => {
    const response = await handler({ req: { method: "GET" } } as unknown as H3Event);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok" });
  });
});
