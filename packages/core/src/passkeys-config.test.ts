import { describe, expect, it } from "vitest";

import { defineConfig } from "./config.ts";

const AUTH = { defaultRole: "user", roles: { user: [] }, permissions: [] } as const;

function configWith(passkeys: unknown) {
  return defineConfig({ auth: { ...AUTH, passkeys } as never });
}

describe("auth.passkeys", () => {
  it("is disabled with derived relying-party defaults when the section is omitted", () => {
    const config = defineConfig({ auth: AUTH });

    expect(config.auth.passkeys).toEqual({
      enabled: false,
      rpName: "Facilis app",
      rpId: undefined,
      origins: [],
      enforcement: "off",
      emailRecovery: false,
    });
  });

  it("accepts an explicit relying party and additional origins", () => {
    const config = configWith({
      enabled: true,
      rpName: "Acme",
      rpId: "example.com",
      origins: ["https://preview.example.com", "http://localhost:5173"],
      enforcement: "enrolled",
      emailRecovery: true,
    });

    expect(config.auth.passkeys).toEqual({
      enabled: true,
      rpName: "Acme",
      rpId: "example.com",
      origins: ["https://preview.example.com", "http://localhost:5173"],
      enforcement: "enrolled",
      emailRecovery: true,
    });
  });

  it("trims the displayed name and keeps the other keys at their defaults", () => {
    expect(configWith({ rpName: "  Acme  " }).auth.passkeys.rpName).toBe("Acme");
    expect(configWith({ enabled: true }).auth.passkeys.rpId).toBeUndefined();
  });

  it("rejects an origin that is not a bare http(s) origin", () => {
    // WebAuthn compares the full origin: a path, query, hash, userinfo or another scheme can
    // never match clientData.origin, so the config must fail at boot instead of at login.
    expect(() => configWith({ origins: ["https://example.com/app"] })).toThrow(/origins/);
    expect(() => configWith({ origins: ["https://example.com?x=1"] })).toThrow(/origins/);
    expect(() => configWith({ origins: ["https://example.com#x"] })).toThrow(/origins/);
    expect(() => configWith({ origins: ["ftp://example.com"] })).toThrow(/origins/);
    expect(() => configWith({ origins: ["https://user:pass@example.com"] })).toThrow(/origins/);
    expect(() => configWith({ origins: ["example.com"] })).toThrow(/origins/);
  });

  it("rejects an rpId that is not a bare hostname", () => {
    expect(() => configWith({ rpId: "https://example.com" })).toThrow(/rpId/);
    expect(() => configWith({ rpId: "example.com:443" })).toThrow(/rpId/);
    expect(() => configWith({ rpId: "example.com/app" })).toThrow(/rpId/);
    expect(() => configWith({ rpId: "" })).toThrow(/rpId/);
  });

  it("accepts every enforcement level when the feature is enabled", () => {
    expect(configWith({ enabled: true, enforcement: "off" }).auth.passkeys.enforcement).toBe("off");
    expect(configWith({ enabled: true, enforcement: "enrolled" }).auth.passkeys.enforcement).toBe(
      "enrolled",
    );
    expect(configWith({ enabled: true, enforcement: "all" }).auth.passkeys.enforcement).toBe("all");
  });

  it("rejects a policy or recovery channel on a disabled feature", () => {
    // Both would be silent no-ops at runtime, so the config must fail where the fix is visible.
    expect(() => configWith({ enforcement: "enrolled" })).toThrow(/enforcement requires enabled/);
    expect(() => configWith({ emailRecovery: true })).toThrow(/emailRecovery requires enabled/);
    expect(() => configWith({ enabled: false, enforcement: "all" })).toThrow(/requires enabled/);
  });

  it("rejects an unknown enforcement level", () => {
    expect(() => configWith({ enabled: true, enforcement: "sometimes" })).toThrow(/enforcement/);
    expect(() => configWith({ enabled: true, emailRecovery: "yes" })).toThrow(/emailRecovery/);
  });

  it("rejects invalid values instead of dropping them", () => {
    expect(() => configWith({ enabled: "yes" })).toThrow(/enabled/);
    expect(() => configWith({ rpName: "" })).toThrow(/rpName/);
    expect(() => configWith({ enabled: true, rpID: "example.com" })).toThrow(/Unrecognized key/);
  });
});
