import { describe, expect, it } from "vitest";

import { CLIENT_CAPABILITY_KINDS } from "./client-capabilities.ts";
import { DEFAULT_CLIENT_CONFIG, facilisClientConfigSchema } from "./client-config.ts";
import { defineConfig, facilisConfigSchema } from "./config.ts";

const auth = { defaultRole: "user", roles: { user: [] } };

function clientErrors(client: unknown): string {
  const result = facilisConfigSchema.safeParse({ auth, client });
  if (result.success) return "";
  return result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n");
}

describe("client config (D-20261206)", () => {
  it("defaults to no declared capabilities", () => {
    const parsed = facilisConfigSchema.parse({ auth });
    expect(parsed.client).toEqual(DEFAULT_CLIENT_CONFIG);
    expect(parsed.client.capabilities).toEqual([]);
  });

  it("parses every v1 capability kind with its reason", () => {
    const capabilities = CLIENT_CAPABILITY_KINDS.map((kind) => ({
      kind,
      reason: `reason for ${kind}`,
    }));
    const parsed = defineConfig({ auth, client: { capabilities } });
    expect(parsed.client.capabilities).toEqual(capabilities);
  });

  it("keeps an explicit empty capability list", () => {
    expect(facilisClientConfigSchema.parse({})).toEqual({ capabilities: [] });
    expect(facilisClientConfigSchema.parse({ capabilities: [] })).toEqual({ capabilities: [] });
  });

  it("rejects an empty or whitespace reason and names the entry", () => {
    for (const reason of ["", "   ", "\t\n"]) {
      const errors = clientErrors({ capabilities: [{ kind: "camera", reason }] });
      expect(errors).toContain("client.capabilities.0.reason");
      expect(errors).toContain("camera");
    }
  });

  it("rejects a missing reason", () => {
    const errors = clientErrors({ capabilities: [{ kind: "camera" }] });
    expect(errors).toContain("client.capabilities.0.reason");
  });

  it("accepts confirmed provenance on a policy entry", () => {
    const confirmed = { at: "2026-12-18T21:00:00Z", by: "user:1" };
    const parsed = defineConfig({
      auth,
      client: { capabilities: [{ kind: "camera", reason: "scan", confirmed }] },
    });
    expect(parsed.client.capabilities[0]?.confirmed).toEqual(confirmed);
    expect(
      clientErrors({
        capabilities: [{ kind: "camera", reason: "scan", confirmed: { at: "", by: "" } }],
      }),
    ).toContain("client.capabilities.0.confirmed.at");
  });

  it("rejects duplicate kind and names the duplicate entry", () => {
    const errors = clientErrors({
      capabilities: [
        { kind: "camera", reason: "first" },
        { kind: "camera", reason: "second" },
      ],
    });
    expect(errors).toContain("client.capabilities.1.kind");
    expect(errors).toContain('camera" is declared twice');
  });

  it("rejects an unknown kind and names the offending value", () => {
    const errors = clientErrors({ capabilities: [{ kind: "usb", reason: "attach a sensor" }] });
    expect(errors).toContain("client.capabilities.0.kind");
    expect(errors).toContain("usb");
  });

  it("rejects unknown keys in the section and in a declaration", () => {
    expect(clientErrors({ allow: ["camera"] })).toContain("Unrecognized");
    expect(
      clientErrors({ capabilities: [{ kind: "camera", reason: "scan", extra: true }] }),
    ).toContain("Unrecognized");
  });

  it("reports the offending entry through defineConfig", () => {
    expect(() =>
      defineConfig({
        auth,
        client: { capabilities: [{ kind: "usb" as never, reason: "attach a sensor" }] },
      }),
    ).toThrow(/usb/);
  });
});
