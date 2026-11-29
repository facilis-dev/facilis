// Behavior of the injected preview base-path client, exercised in a sandbox with the REAL
// source string. The sandbox stands in for the preview document: window, location, the native
// fetch/XHR/EventSource and, for the ordering case, the D-200 metrics client.
import { describe, expect, it } from "vitest";

import { DEV_METRICS_CLIENT_SOURCE } from "./dev-metrics-client.ts";
import { PREVIEW_BASE_CLIENT_SOURCE, PREVIEW_BASE_MARKER } from "./preview-base-client.ts";
import { rewritePreviewUrl } from "./preview-base-path.ts";

const ORIGIN = "http://host";
const BASE = "/preview/3000";

interface Call {
  url: string;
  init?: RequestInit;
  method?: string;
  body?: string;
  signal?: AbortSignal;
}

type MessageListener = (event: { source: unknown; data: unknown }) => void;

function sandbox(pathname = BASE + "/todos") {
  const calls: Call[] = [];
  const batches: unknown[] = [];
  const listeners: MessageListener[] = [];
  const timers: (() => void)[] = [];

  const nativeFetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const call: Call = { url, init };
    if (input instanceof Request) {
      call.method = input.method;
      call.signal = input.signal;
      if (input.method !== "GET" && input.method !== "HEAD") call.body = await input.text();
    }
    calls.push(call);
    return new Response("ok", { status: 200 });
  };

  class FakeXhr {
    status = 0;
    open(_method: string, url: string): void {
      calls.push({ url: String(url) });
    }
    send(): void {}
    addEventListener(): void {}
  }

  class FakeEventSource {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    readonly url: string;
    constructor(url: string) {
      this.url = String(url);
      calls.push({ url: this.url });
    }
    addEventListener(): void {}
  }

  const win: Record<string, unknown> = {
    fetch: nativeFetch,
    XMLHttpRequest: FakeXhr,
    EventSource: FakeEventSource,
    addEventListener: (type: string, fn: MessageListener) => {
      if (type === "message") listeners.push(fn);
    },
    parent: { postMessage: (message: unknown) => batches.push(message) },
  };
  const location = { href: ORIGIN + pathname, origin: ORIGIN, pathname };

  const install = (source: string) => {
    new Function("window", "location", "performance", "setInterval", "clearInterval", source)(
      win,
      location,
      performance,
      (fn: () => void) => {
        timers.push(fn);
        return 1;
      },
      () => {},
    );
  };

  return {
    win,
    calls,
    batches,
    install,
    fetch: (input: string | URL | Request, init?: RequestInit) =>
      (win.fetch as typeof globalThis.fetch)(input, init),
    send: (data: unknown, source: unknown = win.parent) => {
      for (const fn of listeners) fn({ source, data });
    },
    flush: () => {
      for (const timer of timers) timer();
    },
    state: () => win.__facilisPreviewBase as { base: string; rewrites: number } | undefined,
  };
}

describe("preview base client", () => {
  it("carries the production-grep marker", () => {
    expect(PREVIEW_BASE_CLIENT_SOURCE).toContain(PREVIEW_BASE_MARKER);
  });

  it("wraps nothing outside the preview (standalone dev at /)", async () => {
    const s = sandbox("/todos");
    const before = s.win.fetch;
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    expect(s.win.fetch).toBe(before);
    expect(s.state()?.base).toBe("");
    await s.fetch("/api/todos");
    expect(s.calls.map((call) => call.url)).toEqual(["/api/todos"]);
  });

  it("prefixes a root-relative fetch with the preview base", async () => {
    const s = sandbox();
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    await s.fetch("/api/todos?filter=open#list");
    expect(s.calls.map((call) => call.url)).toEqual([BASE + "/api/todos?filter=open#list"]);
    expect(s.state()?.rewrites).toBe(1);
  });

  // The same table as preview-base-path.test.ts: the string in the page and the pure rule
  // must agree on every case, including the ones that must NOT be rewritten.
  const table = [
    "/api/todos",
    "/",
    "/api/todos?filter=open#list",
    BASE + "/api/todos",
    BASE,
    "/preview/4000/api/todos",
    "/__facilis/manifest",
    "/__facilis",
    "/@vite/client",
    "/@id/abc",
    "/@fs/tmp/app.ts",
    "/node_modules/.vite/deps/react.js",
    "//cdn.example.com/api",
    "https://other.example/api/todos",
    "api/todos",
  ];
  it.each(table)("matches the pure rewrite rule for %s", async (url) => {
    const s = sandbox();
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    await s.fetch(url);
    expect(s.calls.map((call) => call.url)).toEqual([rewritePreviewUrl(url, BASE) ?? url]);
  });

  it("rewrites URL objects and Request objects, preserving method, body and signal", async () => {
    const s = sandbox();
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    await s.fetch(new URL("/api/a", ORIGIN));
    expect(s.calls[0]?.url).toBe(ORIGIN + BASE + "/api/a");

    const controller = new AbortController();
    const request = new Request(ORIGIN + "/api/b", {
      method: "POST",
      body: "payload",
      headers: { "x-token": "t" },
      signal: controller.signal,
    });
    const response = await s.fetch(request);
    expect(response.status).toBe(200);
    expect(s.calls[1]).toMatchObject({
      url: ORIGIN + BASE + "/api/b",
      method: "POST",
      body: "payload",
    });
    // new Request(url, request) keeps an abort FOLLOWING signal, not the same object: what
    // matters is that aborting the caller's controller still reaches the rewritten request.
    expect(s.calls[1]?.signal?.aborted).toBe(false);
    controller.abort();
    expect(s.calls[1]?.signal?.aborted).toBe(true);
  });

  it("passes the caller's init through untouched when nothing is rewritten", async () => {
    const s = sandbox();
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    const init: RequestInit = { method: "POST", body: "x" };
    await s.fetch("/__facilis/dev/query", init);
    expect(s.calls[0]?.url).toBe("/__facilis/dev/query");
    expect(s.calls[0]?.init).toBe(init);
  });

  it("rewrites XHR open and leaves framework URLs alone", () => {
    const s = sandbox();
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    const Xhr = s.win.XMLHttpRequest as new () => { open(method: string, url: string): void };
    new Xhr().open("GET", "/api/todos");
    new Xhr().open("POST", "/__facilis/dev/query");
    expect(s.calls.map((call) => call.url)).toEqual([BASE + "/api/todos", "/__facilis/dev/query"]);
  });

  it("rewrites EventSource and keeps its statics", () => {
    const s = sandbox();
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    const EventSource = s.win.EventSource as typeof FakeEventSourceForTest;
    new EventSource("/api/events");
    expect(s.calls.map((call) => call.url)).toEqual([BASE + "/api/events"]);
    expect(EventSource.CONNECTING).toBe(0);
  });

  it("is idempotent under re-injection (HMR)", async () => {
    const s = sandbox();
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    const wrapped = s.win.fetch;
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    expect(s.win.fetch).toBe(wrapped);
    await s.fetch("/api/todos");
    expect(s.calls).toHaveLength(1);
  });

  // D-200 ordering: the metrics wrapper is enabled later, so it wraps the base shim and
  // records the app-relative route the caller wrote, while the call itself is rewritten.
  it("keeps the metrics wrapper outside, recording app-relative routes", async () => {
    const s = sandbox();
    s.install(PREVIEW_BASE_CLIENT_SOURCE);
    s.install(DEV_METRICS_CLIENT_SOURCE);
    s.send({ source: "vv-metrics", type: "enable", token: "tok", routes: ["/api/todos"] });
    await s.fetch("/api/todos");
    s.flush();
    expect(s.calls.map((call) => call.url)).toEqual([BASE + "/api/todos"]);
    expect(s.batches).toEqual([
      expect.objectContaining({
        token: "tok",
        samples: [expect.objectContaining({ route: "/api/todos" })],
      }),
    ]);
  });
});

declare class FakeEventSourceForTest {
  static CONNECTING: number;
  constructor(url: string);
}
