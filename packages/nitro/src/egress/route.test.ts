import { describe, expect, it } from "vitest";
import type { FacilisEgressTarget } from "@facilis.dev/core";

import {
  buildEgressUrl,
  egressRequestHeaders,
  isEgressMethodAllowed,
  matchEgressTarget,
  readEgressConfig,
  rewriteEgressRequest,
  type EgressRewrite,
} from "./route.ts";

const IDE_ORIGIN = "https://ide.example.com";
const API = "https://api.example.com";
const BRIDGE = "https://ide.example.com/__facilis/dev/egress";

function target(overrides: Partial<FacilisEgressTarget> = {}): FacilisEgressTarget {
  return {
    id: "api",
    origin: API,
    methods: ["GET", "POST"],
    headers: ["accept", "content-type"],
    ...overrides,
  };
}

function rewrite(
  url: string,
  method = "GET",
  targets: readonly FacilisEgressTarget[] = [target()],
): EgressRewrite | null {
  return rewriteEgressRequest({ targets, ideOrigin: IDE_ORIGIN, url: new URL(url), method });
}

describe("rewriteEgressRequest", () => {
  it("rewrites a declared target, preserving path and query and putting the id in the path", () => {
    expect(rewrite(`${API}/v1/users?page=2&sort=asc`)).toEqual({
      url: `${BRIDGE}/api/v1/users?page=2&sort=asc`,
      targetId: "api",
    });
  });

  it("leaves an undeclared origin untouched", () => {
    expect(rewrite("https://other.example.com/v1/users")).toBeNull();
    // Exact origin match: a suffix-inheriting host must not borrow the target's authority.
    expect(rewrite("https://api.example.com.evil/v1/users")).toBeNull();
  });

  it("leaves a call to the IDE origin itself untouched", () => {
    expect(rewrite(`${IDE_ORIGIN}/__facilis/manifest`)).toBeNull();
  });

  it("leaves non-http(s) schemes untouched", () => {
    expect(rewrite("ftp://api.example.com/file")).toBeNull();
    expect(rewrite("data:text/plain,hello")).toBeNull();
  });

  it("leaves a method the target did not declare untouched", () => {
    expect(rewrite(`${API}/v1/users`, "DELETE")).toBeNull();
    expect(rewrite(`${API}/v1/users`, "PUT")).toBeNull();
  });

  it("compares methods upper-case", () => {
    expect(rewrite(`${API}/v1/users`, "post")).toEqual({
      url: `${BRIDGE}/api/v1/users`,
      targetId: "api",
    });
  });

  it("rewrites the first target whose origin matches", () => {
    const second = target({ id: "api-second", origin: "https://second.example.com" });
    expect(rewrite("https://second.example.com/x", "GET", [target(), second])?.targetId).toBe(
      "api-second",
    );
  });
});

describe("buildEgressUrl", () => {
  it("keeps a protocol-relative path under the IDE origin", () => {
    // A path beginning with "//" is an authority to `new URL(path, origin)`; concatenation
    // keeps it inside the bridge path and the request never leaves the IDE origin.
    const built = buildEgressUrl(target(), IDE_ORIGIN, new URL(`${API}//evil.example/x`));
    expect(built).toBe(`${BRIDGE}/api//evil.example/x`);
    expect(new URL(built).origin).toBe(IDE_ORIGIN);
  });
});

describe("egressRequestHeaders", () => {
  it("copies only declared header names, in lower case", () => {
    const headers = egressRequestHeaders(
      target({ headers: ["accept", "content-type"] }),
      new Headers({
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Undeclared": "1",
      }),
    );
    expect(Object.fromEntries(headers)).toEqual({
      accept: "application/json",
      "content-type": "application/json",
    });
  });

  it("never forwards a forbidden header even when a target lists it", () => {
    // The schema rejects this shape, but the runtime filter is the last line of defence for a
    // hand-built target object.
    const headers = egressRequestHeaders(
      target({ headers: ["accept", "cookie", "host", "origin", "referer"] }),
      new Headers({
        accept: "text/plain",
        cookie: "session=secret",
        host: "api.example.com",
        origin: "https://tab.example.com",
        referer: "https://tab.example.com/",
      }),
    );
    expect(Object.fromEntries(headers)).toEqual({ accept: "text/plain" });
  });

  it("returns empty headers for an undefined source", () => {
    expect([...egressRequestHeaders(target(), undefined).keys()]).toEqual([]);
  });
});

describe("matchEgressTarget and isEgressMethodAllowed", () => {
  it("matches the exact origin only", () => {
    expect(matchEgressTarget([target()], new URL(`${API}/x`))?.id).toBe("api");
    expect(matchEgressTarget([target()], new URL("https://api.example.com:8443/x"))).toBeNull();
  });

  it("compares the method upper-case against the declared list", () => {
    expect(isEgressMethodAllowed(target(), "post")).toBe(true);
    expect(isEgressMethodAllowed(target(), "DELETE")).toBe(false);
  });
});

describe("readEgressConfig", () => {
  it("applies the schema defaults to an enabled section", () => {
    const config = readEgressConfig({ enabled: true, targets: [{ id: "api", origin: API }] });
    expect(config).toEqual({
      enabled: true,
      targets: [
        {
          id: "api",
          origin: API,
          methods: ["GET", "HEAD"],
          headers: ["accept", "content-type"],
        },
      ],
    });
  });

  it("degrades to disabled on garbage instead of throwing at boot", () => {
    for (const value of [undefined, null, "nope", 42, [], { enabled: "yes" }, { targets: {} }]) {
      expect(readEgressConfig(value)).toEqual({ enabled: false, targets: [] });
    }
  });

  it("rejects unknown keys and forbidden headers as a whole section", () => {
    expect(readEgressConfig({ enabled: true, unknown: true })).toEqual({
      enabled: false,
      targets: [],
    });
    expect(
      readEgressConfig({
        enabled: true,
        targets: [{ id: "api", origin: API, headers: ["cookie"] }],
      }),
    ).toEqual({ enabled: false, targets: [] });
  });
});
