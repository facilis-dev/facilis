import { describe, expect, it } from "vitest";
import {
  applySetCookie,
  cookiePathMatches,
  defaultCookiePath,
  formatSessionSnapshot,
  parseSessionSnapshot,
  pruneSessionCookies,
  SESSION_COOKIES_MAX,
  SESSION_COOKIE_MAX_BYTES,
  SESSION_SNAPSHOT_MAX_BYTES,
  sessionCookieHeader,
  type SessionCookie,
} from "./session-cookies";

const NOW = Date.parse("2026-11-29T10:00:00Z");

function header(jar: SessionCookie[], path: string, now = NOW): string {
  return sessionCookieHeader(jar, path, now);
}

describe("default-path", () => {
  it("takes the directory of the request, never '/' by default", () => {
    expect(defaultCookiePath("/api/login")).toBe("/api");
    expect(defaultCookiePath("/api/")).toBe("/api");
    expect(defaultCookiePath("/login")).toBe("/");
    expect(defaultCookiePath("/")).toBe("/");
    expect(defaultCookiePath("no-slash")).toBe("/");
  });

  it("keeps an API cookie off the rest of the port", () => {
    const jar = applySetCookie([], "sid=abc", "/api/login", NOW);
    expect(header(jar, "/")).toBe("");
    expect(header(jar, "/api/me")).toBe("sid=abc");
    expect(header(jar, "/apix")).toBe("");
  });
});

describe("path-match", () => {
  it("needs the segment boundary", () => {
    expect(cookiePathMatches("/foo", "/foo")).toBe(true);
    expect(cookiePathMatches("/foo", "/foo/bar")).toBe(true);
    expect(cookiePathMatches("/foo/", "/foo/bar")).toBe(true);
    expect(cookiePathMatches("/foo", "/foobar")).toBe(false);
    expect(cookiePathMatches("/", "/anything")).toBe(true);
  });
});

describe("applySetCookie", () => {
  it("identifies a cookie by name AND path", () => {
    let jar = applySetCookie([], "sid=root; Path=/", "/", NOW);
    jar = applySetCookie(jar, "sid=admin; Path=/admin", "/", NOW);
    expect(jar).toHaveLength(2);
    expect(header(jar, "/admin/users")).toBe("sid=admin; sid=root");
    expect(header(jar, "/")).toBe("sid=root");
  });

  it("replaces a cookie with the same name and path", () => {
    let jar = applySetCookie([], "sid=a; Path=/", "/", NOW);
    jar = applySetCookie(jar, "sid=b; Path=/", "/", NOW);
    expect(jar).toHaveLength(1);
    expect(header(jar, "/")).toBe("sid=b");
  });

  it("deletes on Max-Age=0, which is what clearSessionCookie sends", () => {
    let jar = applySetCookie([], "sid=a; Path=/", "/", NOW);
    jar = applySetCookie(jar, "sid=; Path=/; Max-Age=0", "/", NOW);
    expect(jar).toHaveLength(0);
    expect(header(jar, "/")).toBe("");
  });

  it("deletes on an Expires in the past", () => {
    let jar = applySetCookie([], "sid=a; Path=/", "/", NOW);
    jar = applySetCookie(jar, "sid=; Expires=Wed, 21 Oct 2015 07:28:00 GMT; Path=/", "/", NOW);
    expect(jar).toHaveLength(0);
  });

  it("lets Max-Age beat Expires", () => {
    // Expires says "long gone", Max-Age says "an hour left": Max-Age wins (RFC 6265 §5.3).
    const jar = applySetCookie(
      [],
      "sid=a; Expires=Wed, 21 Oct 2015 07:28:00 GMT; Max-Age=3600; Path=/",
      "/",
      NOW,
    );
    expect(jar).toHaveLength(1);
    expect(jar[0].expiresAt).toBe(NOW + 3_600_000);
  });

  it("keeps a session cookie (no Max-Age, no Expires) until the app clears it", () => {
    const jar = applySetCookie([], "sid=a; Path=/; HttpOnly; SameSite=Lax", "/", NOW);
    expect(jar[0].expiresAt).toBeNull();
    expect(header(jar, "/", NOW + 10 * 86_400_000)).toBe("sid=a");
  });

  it("drops an oversized cookie rather than truncating a signed session id", () => {
    const jar = applySetCookie([], `sid=${"x".repeat(SESSION_COOKIE_MAX_BYTES)}; Path=/`, "/", NOW);
    expect(jar).toHaveLength(0);
  });

  it("drops a jar's oldest cookies past the bound, never the one just set", () => {
    let jar: SessionCookie[] = [];
    for (let i = 0; i <= SESSION_COOKIES_MAX; i++) {
      jar = applySetCookie(jar, `c${i}=v; Path=/`, "/", NOW);
    }
    expect(jar).toHaveLength(SESSION_COOKIES_MAX);
    expect(header(jar, "/")).toContain(`c${SESSION_COOKIES_MAX}=v`);
    expect(header(jar, "/")).not.toContain("c0=v");
  });

  it("ignores a malformed line instead of throwing", () => {
    const jar = applySetCookie([], "no-equals-sign", "/", NOW);
    expect(jar).toHaveLength(0);
    expect(applySetCookie([], null, "/", NOW)).toHaveLength(0);
  });

  it("orders the header by path length, then creation", () => {
    let jar = applySetCookie([], "a=1; Path=/", "/", NOW);
    jar = applySetCookie(jar, "b=2; Path=/admin", "/", NOW);
    jar = applySetCookie(jar, "c=3; Path=/", "/", NOW);
    expect(header(jar, "/admin/x")).toBe("b=2; a=1; c=3");
  });

  it("ignores a relative Path attribute and falls back to the default-path", () => {
    const jar = applySetCookie([], "sid=a; Path=relative", "/api/login", NOW);
    expect(jar[0].path).toBe("/api");
  });

  it("strips the query string before matching", () => {
    const jar = applySetCookie([], "sid=a; Path=/", "/", NOW);
    expect(header(jar, "/api/me?tab=1")).toBe("sid=a");
  });
});

describe("pruneSessionCookies", () => {
  it("drops expired entries and keeps the array when nothing changed", () => {
    const jar = applySetCookie([], "sid=a; Max-Age=60; Path=/", "/", NOW);
    expect(pruneSessionCookies(jar, NOW + 30_000)).toBe(jar);
    expect(pruneSessionCookies(jar, NOW + 120_000)).toHaveLength(0);
  });
});

describe("snapshot file", () => {
  it("round-trips a project's jars, one per port", () => {
    const jarA = applySetCookie([], "sid=a; Path=/", "/", NOW);
    const jarB = applySetCookie([], "token=b; Path=/api", "/api/login", NOW);
    const text = formatSessionSnapshot(
      [
        { port: 3000, cookies: jarA },
        { port: 5173, cookies: jarB },
      ],
      NOW,
    );
    const parsed = parseSessionSnapshot(text, NOW);
    expect(parsed.map((p) => p.port)).toEqual([3000, 5173]);
    expect(header(parsed[0].cookies, "/")).toBe("sid=a");
    expect(header(parsed[1].cookies, "/api/me")).toBe("token=b");
  });

  it("is empty — never an error — for a corrupt, foreign or newer file", () => {
    expect(parseSessionSnapshot("not json", NOW)).toEqual([]);
    expect(parseSessionSnapshot("[]", NOW)).toEqual([]);
    expect(parseSessionSnapshot('{"v":1}', NOW)).toEqual([]);
    expect(
      parseSessionSnapshot('{"v":2,"ports":{"3000":[{"name":"a","value":"b"}]}}', NOW),
    ).toEqual([]);
    expect(parseSessionSnapshot(null, NOW)).toEqual([]);
    expect(parseSessionSnapshot("x".repeat(SESSION_SNAPSHOT_MAX_BYTES + 1), NOW)).toEqual([]);
  });

  it("skips entries it cannot trust instead of failing the whole file", () => {
    const text = JSON.stringify({
      v: 1,
      ports: {
        "3000": [{ name: "sid", value: "a", path: "/", expiresAt: null }, { name: 5 }, "junk"],
        banana: [{ name: "x", value: "y", path: "/" }],
        "5173": [{ name: "old", value: "z", path: "/", expiresAt: 1 }],
      },
    });
    const parsed = parseSessionSnapshot(text, NOW);
    expect(parsed.map((p) => p.port)).toEqual([3000]);
    expect(parsed[0].cookies.map((c) => c.name)).toEqual(["sid"]);
  });

  it("does not write an empty jar or an expired cookie", () => {
    const text = formatSessionSnapshot(
      [{ port: 3000, cookies: applySetCookie([], "sid=a; Max-Age=1; Path=/", "/", NOW) }],
      NOW + 5_000,
    );
    expect(JSON.parse(text)).toEqual({ v: 1, ports: {} });
  });
});
