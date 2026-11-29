import { afterAll, describe, expect, it } from "vitest";
import { EGRESS_BRIDGE_PREFIX, EGRESS_METHODS } from "@facilis.dev/core";
import { createEgressProxy, EGRESS_ROUTE_PREFIX } from "../egress-proxy/handler.mjs";

const BASE = `https://ide.facilis.dev${EGRESS_BRIDGE_PREFIX}`;

const TARGETS = [
  { id: "api", origin: "https://api.acme.example" },
  { id: "billing", origin: "https://billing.acme.example" },
] as const;

// One marker used for every secret in the suite: if it ever reaches the log, one of the
// assertions below fails.
const SECRET = "SECRET-MARKER";
const COOKIE = `session=${SECRET}`;
const QUERY = `token=${SECRET}`;

// Every log call in the suite, checked once at the end for header, cookie, query and host
// leakage, including in tests whose own log assertion is narrower.
const allLogs: string[] = [];

interface RecordedCall {
  url: string;
  init: RequestInit;
}

type Respond = (call: RecordedCall) => Response | Promise<Response>;

interface Harness {
  proxy: { fetch: (request: Request) => Promise<Response> };
  calls: RecordedCall[];
  logs: string[];
}

function okResponse(): Response {
  return new Response("ok", { status: 200, headers: { "content-type": "text/plain" } });
}

function harness(
  options: {
    respond?: Respond;
    targets?: readonly { id: string; origin: string }[];
    enabled?: boolean;
    allowedOrigins?: readonly string[];
  } = {},
): Harness {
  const { respond = okResponse, targets = TARGETS, enabled = true, allowedOrigins = [] } = options;
  const calls: RecordedCall[] = [];
  const logs: string[] = [];
  const fetchImpl = async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const call = { url: String(input), init };
    calls.push(call);
    return respond(call);
  };
  const proxy = createEgressProxy({
    targets,
    enabled,
    allowedOrigins,
    fetchImpl,
    log: (message) => {
      logs.push(message);
      allLogs.push(message);
    },
  });
  return { proxy, calls, logs };
}

function forwardedHeaders(call: RecordedCall | undefined): Headers {
  return new Headers(call?.init.headers);
}

describe("egress bridge handler", () => {
  it("shares its route prefix with @facilis.dev/core", () => {
    expect(EGRESS_ROUTE_PREFIX).toBe(EGRESS_BRIDGE_PREFIX);
  });

  it("forwards a declared target's path and query with only allowlisted headers", async () => {
    const { calls, logs, proxy } = harness();
    const request = new Request(`${BASE}/api/users/42?page=2`, {
      headers: {
        authorization: `Bearer ${SECRET}`,
        "content-type": "application/json",
        accept: "application/json",
        "accept-language": "en",
        "cache-control": "no-cache",
        pragma: "no-cache",
        range: "bytes=0-9",
        "if-match": '"v1"',
        "if-none-match": '"v2"',
        "if-modified-since": "Wed, 21 Oct 2015 07:28:00 GMT",
        "if-unmodified-since": "Wed, 21 Oct 2015 07:28:00 GMT",
        "x-requested-with": "fetch",
        "x-api-key": SECRET,
        cookie: COOKIE,
        origin: "https://ide.facilis.dev",
        referer: "https://ide.facilis.dev/",
        "x-forwarded-for": "203.0.113.7",
        "accept-encoding": "gzip",
      },
    });

    const response = await proxy.fetch(request);

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.url).toBe("https://api.acme.example/users/42?page=2");
    expect(call?.init.method).toBe("GET");
    expect(call?.init.redirect).toBe("manual");

    const forwarded = forwardedHeaders(call);
    expect([...forwarded.keys()].toSorted()).toEqual(
      [
        "accept",
        "accept-language",
        "authorization",
        "cache-control",
        "content-type",
        "if-match",
        "if-modified-since",
        "if-none-match",
        "if-unmodified-since",
        "pragma",
        "range",
        "x-api-key",
        "x-requested-with",
      ].toSorted(),
    );
    expect(forwarded.get("authorization")).toBe(`Bearer ${SECRET}`);
    expect(forwarded.get("x-api-key")).toBe(SECRET);
    for (const dropped of [
      "cookie",
      "host",
      "origin",
      "referer",
      "x-forwarded-for",
      "accept-encoding",
    ]) {
      expect(forwarded.get(dropped)).toBeNull();
    }

    // A successful forward is not a reportable reason: the dev server stays quiet.
    expect(logs).toHaveLength(0);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://ide.facilis.dev");
    expect(response.headers.get("vary")).toBe("origin");
  });

  it("never forwards cookie even when it is the only credential", async () => {
    const { calls, proxy } = harness();
    await proxy.fetch(
      new Request(`${BASE}/api/me`, { headers: { cookie: COOKIE, authorization: "Bearer t" } }),
    );
    const forwarded = forwardedHeaders(calls[0]);
    expect(forwarded.get("cookie")).toBeNull();
    expect(forwarded.get("authorization")).toBe("Bearer t");
  });

  it("answers 404 for a target the deployment did not declare, once per id", async () => {
    const { calls, logs, proxy } = harness();
    const first = await proxy.fetch(new Request(`${BASE}/other/one`));
    const second = await proxy.fetch(new Request(`${BASE}/other/two`));
    expect(first.status).toBe(404);
    expect(second.status).toBe(404);
    expect(calls).toHaveLength(0);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('"other"');
    expect(logs[0]).toContain("not declared");
  });

  it("answers 404 while disabled and logs the fixed line exactly once", async () => {
    const { calls, logs, proxy } = harness({ enabled: false });
    const first = await proxy.fetch(new Request(`${BASE}/api/users`));
    const second = await proxy.fetch(new Request(`${BASE}/api/users`));
    expect(first.status).toBe(404);
    expect(second.status).toBe(404);
    expect(calls).toHaveLength(0);
    expect(logs).toEqual([
      "egress bridge is disabled in this deployment; enable network.egress to use it",
    ]);
  });

  it("refuses a foreign browser origin with no CORS headers", async () => {
    const { calls, proxy } = harness();
    const response = await proxy.fetch(
      new Request(`${BASE}/api/users`, { headers: { origin: "https://evil.example" } }),
    );
    expect(response.status).toBe(403);
    expect(await response.text()).toBe("origin not allowed");
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("accepts a request with no Origin header", async () => {
    const { calls, proxy } = harness();
    const response = await proxy.fetch(new Request(`${BASE}/api/users`));
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    // No browser to answer: no CORS headers at all.
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("echoes CORS for the deployment's own origin and for an operator-named one", async () => {
    const own = harness();
    const ownResponse = await own.proxy.fetch(
      new Request(`${BASE}/api/users`, { headers: { origin: "https://ide.facilis.dev" } }),
    );
    expect(ownResponse.headers.get("access-control-allow-origin")).toBe("https://ide.facilis.dev");
    expect(ownResponse.headers.get("access-control-allow-methods")).toBe(EGRESS_METHODS.join(", "));

    const named = harness({ allowedOrigins: ["https://ide.acme.example"] });
    const namedResponse = await named.proxy.fetch(
      new Request(`${BASE}/api/users`, { headers: { origin: "https://ide.acme.example" } }),
    );
    expect(namedResponse.status).toBe(200);
    expect(namedResponse.headers.get("access-control-allow-origin")).toBe(
      "https://ide.acme.example",
    );

    const other = await named.proxy.fetch(
      new Request(`${BASE}/api/users`, { headers: { origin: "https://ide.other.example" } }),
    );
    expect(other.status).toBe(403);
  });

  it("rejects a method outside the allowed set without contacting upstream", async () => {
    const { calls, proxy } = harness();
    const response = await proxy.fetch(new Request(`${BASE}/api/users`, { method: "PROPFIND" }));
    expect(response.status).toBe(405);
    expect(calls).toHaveLength(0);
  });

  it("answers a preflight with 204, CORS and only forwardable header names", async () => {
    const { calls, proxy } = harness();
    const response = await proxy.fetch(
      new Request(`${BASE}/api/users`, {
        method: "OPTIONS",
        headers: {
          origin: "https://ide.facilis.dev",
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type, x-api-key, cookie",
        },
      }),
    );
    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    expect(calls).toHaveLength(0);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://ide.facilis.dev");
    expect(response.headers.get("access-control-allow-methods")).toBe(EGRESS_METHODS.join(", "));
    const allowed = response.headers.get("access-control-allow-headers") ?? "";
    expect(allowed).toContain("content-type");
    expect(allowed).toContain("x-api-key");
    expect(allowed).not.toContain("cookie");
  });

  it("still answers 404 for a preflight to an undeclared target", async () => {
    const { calls, proxy } = harness();
    const response = await proxy.fetch(
      new Request(`${BASE}/nope/users`, {
        method: "OPTIONS",
        headers: { origin: "https://ide.facilis.dev" },
      }),
    );
    expect(response.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it("passes a same-origin redirect through with the Location rewritten", async () => {
    const { proxy } = harness({
      respond: () =>
        new Response(null, {
          status: 302,
          headers: {
            location: "https://api.acme.example/login?next=%2Fusers",
            "set-cookie": "upstream=secret",
          },
        }),
    });
    const response = await proxy.fetch(new Request(`${BASE}/api/users`));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${EGRESS_BRIDGE_PREFIX}/api/login?next=%2Fusers`,
    );
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("resolves a relative Location against the upstream URL", async () => {
    const { proxy } = harness({
      respond: () => new Response(null, { status: 307, headers: { location: "/login?x=1" } }),
    });
    const response = await proxy.fetch(new Request(`${BASE}/api/users?q=2`));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${EGRESS_BRIDGE_PREFIX}/api/login?x=1`);
  });

  it("refuses an off-origin redirect with an opaque 502 and a fixed log line", async () => {
    const { logs, proxy } = harness({
      respond: () =>
        new Response(null, {
          status: 302,
          headers: { location: `https://evil.example/steal?${QUERY}` },
        }),
    });
    const response = await proxy.fetch(
      new Request(`${BASE}/api/private-path?${QUERY}`, {
        headers: { origin: "https://ide.facilis.dev" },
      }),
    );
    expect(response.status).toBe(502);
    expect(response.headers.get("content-type")).toBe("text/plain");
    // Readable by the caller, not an opaque CORS failure: the bridge echoes its own CORS.
    expect(response.headers.get("access-control-allow-origin")).toBe("https://ide.facilis.dev");
    const body = await response.text();
    expect(body).toBe("egress bridge: upstream redirect refused");
    expect(body).not.toContain("evil.example");
    expect(body).not.toContain(SECRET);

    expect(logs).toEqual(["egress: redirect outside the declared origin refused for target api"]);
    // The refused host and path never reach the log.
    expect(logs[0]).not.toContain("evil.example");
    expect(logs[0]).not.toContain("/steal");
    expect(logs[0]).not.toContain(SECRET);

    // A repeat for the same target is coalesced, not a second line.
    await proxy.fetch(new Request(`${BASE}/api/again?${QUERY}`));
    expect(logs).toHaveLength(1);
  });

  it("refuses a redirect with no usable Location", async () => {
    const { logs, proxy } = harness({
      respond: () => new Response(null, { status: 302 }),
    });
    const response = await proxy.fetch(new Request(`${BASE}/api/users`));
    expect(response.status).toBe(502);
    expect(logs).toHaveLength(1);
  });

  it("maps an upstream failure to an opaque 502", async () => {
    const { proxy } = harness({
      respond: () => {
        throw new Error(`ECONNREFUSED 10.0.0.5 ${SECRET}`);
      },
    });
    const response = await proxy.fetch(new Request(`${BASE}/api/users`));
    expect(response.status).toBe(502);
    expect(response.headers.get("content-type")).toBe("text/plain");
    const body = await response.text();
    expect(body).toBe("egress bridge: upstream request failed");
    expect(body).not.toContain(SECRET);
    expect(body).not.toContain("10.0.0.5");
  });

  it("copies upstream headers except cookies, hop-by-hop and CORS", async () => {
    const { proxy } = harness({
      respond: () =>
        new Response("pack", {
          status: 200,
          headers: {
            "content-type": "application/octet-stream",
            "set-cookie": COOKIE,
            "content-encoding": "gzip",
            "content-length": "4",
            "transfer-encoding": "chunked",
            connection: "keep-alive",
            "keep-alive": "timeout=5",
            upgrade: "h2c",
            "access-control-allow-origin": "*",
            "x-upstream": "kept",
          },
        }),
    });
    const response = await proxy.fetch(new Request(`${BASE}/api/download`));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/octet-stream");
    expect(response.headers.get("x-upstream")).toBe("kept");
    for (const stripped of [
      "set-cookie",
      "content-encoding",
      "content-length",
      "transfer-encoding",
      "connection",
      "keep-alive",
      "upgrade",
      "access-control-allow-origin",
    ]) {
      expect(response.headers.get(stripped)).toBeNull();
    }
    expect(await response.text()).toBe("pack");
  });

  it("streams the upstream response body without buffering", async () => {
    const { proxy } = harness({
      respond: () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode("streamed"));
              controller.close();
            },
          }),
          { status: 200, headers: { "content-type": "text/plain" } },
        ),
    });
    const response = await proxy.fetch(new Request(`${BASE}/api/stream`));
    expect(response.body).not.toBeNull();
    expect(response.body).toBeInstanceOf(ReadableStream);
    expect(await response.text()).toBe("streamed");
  });

  it("hands the request body stream to fetchImpl without reading it", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("payload"));
        controller.close();
      },
    });
    const request = new Request(`${BASE}/api/upload`, {
      method: "POST",
      body,
      duplex: "half",
      headers: { "content-type": "application/octet-stream" },
    } as RequestInit & { duplex: "half" });

    const { calls, proxy } = harness();
    const response = await proxy.fetch(request);

    expect(response.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init.body).toBeInstanceOf(ReadableStream);
    // bodyUsed flips only when someone reads or cancels the body: the bridge and the fake
    // upstream both left it untouched, so a large upload is never buffered here.
    expect(request.bodyUsed).toBe(false);
  });

  it("carries no body on 204 and 304", async () => {
    const statuses = [204, 304];
    const responses = await Promise.all(
      statuses.map((status) => {
        const { proxy } = harness({
          respond: () => new Response(null, { status }),
        });
        return proxy.fetch(new Request(`${BASE}/api/users`));
      }),
    );
    expect(responses.map((response) => response.status)).toEqual(statuses);
    for (const response of responses) expect(response.body).toBeNull();
  });
});

afterAll(() => {
  const joined = allLogs.join("\n");
  // The suite exercised the reportable paths, so an empty log would make this vacuous.
  expect(allLogs.length).toBeGreaterThan(0);
  expect(joined).not.toContain(SECRET);
  expect(joined).not.toContain(COOKIE);
  expect(joined).not.toContain("api.acme.example");
  expect(joined).not.toContain("evil.example");
  expect(joined).not.toContain("?");
});
