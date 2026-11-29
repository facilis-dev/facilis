import { describe, expect, it } from "vitest";

import { defineConfig, facilisConfigSchema } from "./config.ts";
import {
  DEFAULT_EGRESS_CONFIG,
  facilisEgressConfigSchema,
  parseEgressOrigin,
} from "./egress-config.ts";

const auth = { defaultRole: "user", roles: { user: [] } };

function parse(section: unknown) {
  return facilisConfigSchema.safeParse({ auth, egress: section });
}

function egressErrors(section: unknown): string {
  const result = parse(section);
  if (result.success) return "";
  return result.error.issues.map((issue) => issue.path.join(".") + ": " + issue.message).join("\n");
}

describe("egress config (D-229)", () => {
  it("defaults to disabled with no targets", () => {
    const parsed = facilisConfigSchema.parse({ auth });
    expect(parsed.egress).toEqual(DEFAULT_EGRESS_CONFIG);
    expect(parsed.egress.enabled).toBe(false);
    expect(parsed.egress.targets).toEqual([]);
  });

  it("fills the method and header defaults per target", () => {
    const parsed = facilisConfigSchema.parse({
      auth,
      egress: {
        enabled: true,
        targets: [{ id: "billing", origin: "https://billing.example.com" }],
      },
    });
    expect(parsed.egress.targets).toEqual([
      {
        id: "billing",
        origin: "https://billing.example.com",
        methods: ["GET", "HEAD"],
        headers: ["accept", "content-type"],
      },
    ]);
  });

  it("keeps the declaration when the bridge is disabled", () => {
    const parsed = facilisConfigSchema.parse({
      auth,
      egress: { targets: [{ id: "crm", origin: "http://127.0.0.1:8080" }] },
    });
    expect(parsed.egress.enabled).toBe(false);
    expect(parsed.egress.targets).toHaveLength(1);
  });

  it("rejects unknown keys instead of ignoring them", () => {
    expect(egressErrors({ allow: [] })).toContain("Unrecognized");
    expect(
      egressErrors({ targets: [{ id: "a", origin: "https://a.example", path: "/x" }] }),
    ).toContain("Unrecognized");
  });

  it("rejects a target without an origin", () => {
    const errors = egressErrors({ enabled: true, targets: [{ id: "a" }] });
    expect(errors).toContain("targets.0.origin");
  });

  it.each([
    "https://api.example.com/",
    "https://api.example.com/v1",
    "https://api.example.com?x=1",
    "https://*.example.com",
    "https://user:pass@api.example.com",
    "ftp://api.example.com",
    "api.example.com",
    "https://api.example.com:443",
  ])("rejects the origin %s", (origin) => {
    expect(egressErrors({ targets: [{ id: "a", origin }] })).toContain("targets.0.origin");
  });

  it("accepts an http origin and a non-default port", () => {
    const parsed = facilisEgressConfigSchema.parse({
      targets: [{ id: "legacy", origin: "http://legacy.internal:8081" }],
    });
    expect(parsed.targets[0]?.origin).toBe("http://legacy.internal:8081");
  });

  it("never lets a target declare a cookie or a hop-by-hop header", () => {
    for (const header of ["cookie", "set-cookie", "host", "origin", "referer", "connection"]) {
      expect(
        egressErrors({ targets: [{ id: "a", origin: "https://a.example", headers: [header] }] }),
      ).toContain("targets.0.headers.0");
    }
  });

  it("rejects a non-lowercase or malformed header name", () => {
    expect(
      egressErrors({ targets: [{ id: "a", origin: "https://a.example", headers: ["X-Api-Key"] }] }),
    ).toContain("lower-case");
    expect(
      egressErrors({
        targets: [{ id: "a", origin: "https://a.example", headers: ["bad header"] }],
      }),
    ).toContain("lower-case");
  });

  it("rejects an unknown method", () => {
    expect(
      egressErrors({ targets: [{ id: "a", origin: "https://a.example", methods: ["TRACE"] }] }),
    ).toContain("targets.0.methods.0");
  });

  it("rejects a duplicated id and a duplicated origin", () => {
    const sameId = egressErrors({
      targets: [
        { id: "a", origin: "https://a.example" },
        { id: "a", origin: "https://b.example" },
      ],
    });
    expect(sameId).toContain('"a" is declared twice');
    const sameOrigin = egressErrors({
      targets: [
        { id: "a", origin: "https://a.example" },
        { id: "b", origin: "https://a.example" },
      ],
    });
    expect(sameOrigin).toContain('"https://a.example" is declared twice');
  });

  it("rejects an id that would break the bridge path", () => {
    for (const id of ["A", "a/b", "-a", "a b", ""]) {
      expect(egressErrors({ targets: [{ id, origin: "https://a.example" }] })).toContain(
        "targets.0.id",
      );
    }
  });

  it("fails defineConfig with the offending path in the message", () => {
    expect(() =>
      defineConfig({ auth, egress: { targets: [{ id: "a", origin: "https://a.example/path" }] } }),
    ).toThrow(/egress.*targets/);
  });

  it("parseEgressOrigin returns the canonical origin or null", () => {
    expect(parseEgressOrigin("https://api.example.com")).toBe("https://api.example.com");
    expect(parseEgressOrigin("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
    expect(parseEgressOrigin("https://api.example.com/")).toBeNull();
    expect(parseEgressOrigin("not a url")).toBeNull();
    expect(parseEgressOrigin("https://a.example/#frag")).toBeNull();
  });
});
