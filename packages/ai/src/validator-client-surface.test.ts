import { describe, expect, it } from "vitest";

import { CONFIG, create, rulesOf, update, validate } from "./testing/fixtures.ts";

const RULE = "client-surface-declared";

const DECLARED_CALL = `import { requestClientCapability } from "@facilis.dev/core/client";

export async function scan(): Promise<unknown> {
  return requestClientCapability("camera", {
    reason: "Scan the QR code",
    request: () => navigator.mediaDevices.getUserMedia({ video: true }),
  });
}
`;

const UNDECLARED_CALL = `export function scan() {
  return navigator.mediaDevices.getUserMedia({ video: true });
}
`;

const RAW_ROUTE = `import { defineRawRoute } from "@facilis.dev/core";

export default defineRawRoute(
  { reason: "signed webhook endpoint", auth: "none" },
  async () => ({}),
);
`;

function configWith(entries: string): string {
  return CONFIG.replace("});", "  client: { capabilities: [" + entries + "] },\n});");
}

describe("rule 25 client-surface-declared (D-20261206, SPEC §8.9)", () => {
  it("rejects a prompting API written outside requestClientCapability", () => {
    const { result } = validate([create("src/scanner.ts", UNDECLARED_CALL)]);
    expect(rulesOf(result.errors)).toContain(RULE);
    expect(result.ok).toBe(false);
    const finding = result.errors.find((entry) => entry.rule === RULE);
    expect(finding?.file).toBe("src/scanner.ts");
    expect(finding?.line).toBe(2);
    expect(finding?.message).toContain('"camera"');
    expect(result.surfaceRequests).toBeUndefined();
  });

  it("accepts a declared DSL call and asks for the client confirmation", () => {
    const { result } = validate([create("src/scanner.ts", DECLARED_CALL)], {
      sources: {
        "facilis.config.ts": configWith('{ kind: "camera", reason: "Scan the QR code" }'),
      },
    });
    expect(result.ok).toBe(true);
    expect(result.surfaceRequests).toHaveLength(1);
    expect(result.surfaceRequests?.[0]).toMatchObject({
      surface: "client",
      path: "src/scanner.ts",
      capability: "camera",
      reason: "Scan the QR code",
    });
    expect(result.surfaceRequests?.[0]?.snippet).toContain("getUserMedia");
  });

  it("rejects a client.capabilities entry without a non-empty reason", () => {
    const { result } = validate(
      [update("facilis.config.ts", configWith('{ kind: "camera", reason: "" }'))],
      { sources: { "facilis.config.ts": CONFIG } },
    );
    expect(rulesOf(result.errors)).toContain(RULE);
    expect(result.ok).toBe(false);
    const finding = result.errors.find((entry) => entry.rule === RULE);
    expect(finding?.file).toBe("facilis.config.ts");
    expect(finding?.message).toContain("non-empty reason");
  });

  it("accepts a confirmed declaration with provenance and suppresses the request", () => {
    const confirmedConfig = configWith(
      '{ kind: "camera", reason: "Scan the QR code", confirmed: { at: "2026-12-18T21:00:00Z", by: "user:1" } }',
    );
    const patches = [
      update("facilis.config.ts", confirmedConfig),
      create("src/scanner.ts", DECLARED_CALL),
    ];
    const unconfirmed = validate(patches, { sources: { "facilis.config.ts": CONFIG } });
    expect(unconfirmed.result.ok).toBe(true);
    expect(unconfirmed.result.surfaceRequests).toHaveLength(2);
    expect(
      unconfirmed.result.surfaceRequests?.every((request) => request.surface === "client"),
    ).toBe(true);
    const confirmed = validate(patches, {
      sources: { "facilis.config.ts": CONFIG },
      confirmedClientSurface: true,
    });
    expect(confirmed.result.ok).toBe(true);
    expect(confirmed.result.surfaceRequests).toBeUndefined();
  });

  it("keeps the server discriminator and the confirmedSurface flow unchanged", () => {
    const patches = [create("server/routes/hook.post.ts", RAW_ROUTE)];
    const first = validate(patches);
    expect(first.result.ok).toBe(true);
    expect(first.result.surfaceRequests).toEqual([
      expect.objectContaining({
        surface: "server",
        path: "server/routes/hook.post.ts",
        capability: "raw-route",
        reason: "signed webhook endpoint",
      }),
    ]);
    const confirmed = validate(patches, { confirmedSurface: true });
    expect(confirmed.result.ok).toBe(true);
    expect(confirmed.result.surfaceRequests).toBeUndefined();
  });
});
