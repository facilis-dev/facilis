import { afterEach, describe, expect, it } from "vitest";
import type { FacilisEgressTarget } from "@facilis.dev/core";

import { EGRESS_BRIDGE_MARKER, installEgressBridge } from "./install.ts";

const IDE_ORIGIN = "https://ide.example.com";
const API = "https://api.example.com";
const BRIDGE = "https://ide.example.com/__facilis/dev/egress";

const originalFetch = globalThis.fetch;
const replacementFetch: typeof globalThis.fetch = async () => new Response("replacement");

interface Call {
  readonly input: string | URL | Request;
  readonly init: RequestInit | undefined;
}

type Handler = (call: Call) => Response | Promise<Response>;

function captureFetch(handler: Handler = () => new Response("ok")): {
  calls: Call[];
  impl: typeof globalThis.fetch;
} {
  const calls: Call[] = [];
  const impl: typeof globalThis.fetch = async (input, init) => {
    const call = { input, init };
    calls.push(call);
    return handler(call);
  };
  return { calls, impl };
}

function target(overrides: Partial<FacilisEgressTarget> = {}): FacilisEgressTarget {
  return {
    id: "api",
    origin: API,
    methods: ["GET", "POST", "PUT"],
    headers: ["accept", "content-type"],
    ...overrides,
  };
}

function firstCall(calls: readonly Call[]): Call {
  const call = calls.at(0);
  if (call === undefined) throw new Error("the fake fetch was not called");
  return call;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("installEgressBridge rewrite", () => {
  it("sends a declared call to the bridge URL with method, filtered headers and body", async () => {
    const { calls, impl } = captureFetch();
    installEgressBridge({ targets: [target()], ideOrigin: `${IDE_ORIGIN}/`, fetchImpl: impl });

    const response = await globalThis.fetch(`${API}/users?q=1`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        cookie: "session=secret",
        "x-extra": "1",
      },
      body: '{"ok":true}',
    });

    expect(await response.text()).toBe("ok");
    const call = firstCall(calls);
    expect(call.input).toBe(`${BRIDGE}/api/users?q=1`);
    expect(call.init?.method).toBe("POST");
    expect(Object.fromEntries(new Headers(call.init?.headers))).toEqual({
      accept: "application/json",
      "content-type": "application/json",
    });
    expect(call.init?.body).toBe('{"ok":true}');
    // Node refuses a streamed body without duplex:"half"; the option is part of the contract.
    expect(call.init?.duplex).toBe("half");
  });

  it("takes the method and headers from a Request input", async () => {
    const { calls, impl } = captureFetch();
    installEgressBridge({ targets: [target()], ideOrigin: IDE_ORIGIN, fetchImpl: impl });

    const request = new Request(`${API}/items`, {
      method: "PUT",
      headers: { accept: "text/plain", cookie: "session=secret" },
    });
    await globalThis.fetch(request);

    const call = firstCall(calls);
    expect(call.input).toBe(`${BRIDGE}/api/items`);
    expect(call.init?.method).toBe("PUT");
    expect(Object.fromEntries(new Headers(call.init?.headers))).toEqual({ accept: "text/plain" });
  });
});

describe("installEgressBridge streaming and faults", () => {
  it("forwards the same stream body without buffering it and keeps the response streaming", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("one"));
        controller.enqueue(new TextEncoder().encode("two"));
        controller.close();
      },
    });
    const responseBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("first"));
        controller.enqueue(new TextEncoder().encode("second"));
        controller.close();
      },
    });
    let received: unknown;
    const { impl } = captureFetch(async (call) => {
      received = call.init?.body;
      // Consume exactly what the real fetch would receive: the caller's stream, untouched.
      expect(await new Response(call.init?.body).text()).toBe("onetwo");
      return new Response(responseBody);
    });
    installEgressBridge({ targets: [target()], ideOrigin: IDE_ORIGIN, fetchImpl: impl });

    // A stream body is legal for fetch but missing from undici-types' BodyInit; RequestInit
    // itself carries duplex, so the cast only widens the body field.
    const response = await globalThis.fetch(`${API}/stream`, {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit);

    expect(received).toBe(body);
    const reader = response.body?.getReader();
    if (reader === undefined) throw new Error("the response has no body");
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("first");
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("second");
  });

  it("forwards the abort signal", async () => {
    const { calls, impl } = captureFetch();
    installEgressBridge({ targets: [target()], ideOrigin: IDE_ORIGIN, fetchImpl: impl });
    const controller = new AbortController();

    await globalThis.fetch(`${API}/slow`, { signal: controller.signal });

    expect(firstCall(calls).init?.signal).toBe(controller.signal);
  });

  it("propagates the original fetch rejection unchanged", async () => {
    const failure = new Error("upstream down");
    const { impl } = captureFetch(() => Promise.reject(failure));
    installEgressBridge({ targets: [target()], ideOrigin: IDE_ORIGIN, fetchImpl: impl });

    await expect(globalThis.fetch(`${API}/fail`)).rejects.toBe(failure);
  });
});

describe("installEgressBridge pass-through", () => {
  it("calls the original fetch with the untouched input and init for an undeclared origin", async () => {
    const { calls, impl } = captureFetch();
    installEgressBridge({ targets: [target()], ideOrigin: IDE_ORIGIN, fetchImpl: impl });
    const init: RequestInit = {
      method: "POST",
      headers: { accept: "text/plain" },
      body: "raw",
    };

    await globalThis.fetch("https://other.example.com/path", init);

    const call = firstCall(calls);
    expect(call.input).toBe("https://other.example.com/path");
    expect(call.init).toBe(init);
  });

  it("leaves a relative URL and a non-http scheme untouched", async () => {
    const { calls, impl } = captureFetch();
    installEgressBridge({ targets: [target()], ideOrigin: IDE_ORIGIN, fetchImpl: impl });

    await globalThis.fetch("/relative/path");
    await globalThis.fetch("ftp://api.example.com/file");

    expect(calls.map((call) => call.input)).toEqual([
      "/relative/path",
      "ftp://api.example.com/file",
    ]);
    expect(calls[0]?.init).toBeUndefined();
    expect(calls[1]?.init).toBeUndefined();
  });
});

describe("installEgressBridge installation", () => {
  it("does not replace the global fetch when targets are empty", () => {
    const { impl } = captureFetch();
    const before = globalThis.fetch;

    const uninstall = installEgressBridge({ targets: [], ideOrigin: IDE_ORIGIN, fetchImpl: impl });

    expect(globalThis.fetch).toBe(before);
    uninstall();
    expect(globalThis.fetch).toBe(before);
  });

  it("does not replace the global fetch without a usable IDE origin and warns once", () => {
    const { impl } = captureFetch();
    const before = globalThis.fetch;
    const warnings: string[] = [];

    installEgressBridge({
      targets: [target()],
      ideOrigin: "",
      fetchImpl: impl,
      warn: (message) => warnings.push(message),
    });
    expect(globalThis.fetch).toBe(before);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("FACILIS_IDE_ORIGIN");

    installEgressBridge({
      targets: [target()],
      ideOrigin: `${IDE_ORIGIN}/not-an-origin`,
      fetchImpl: impl,
      warn: (message) => warnings.push(message),
    });
    expect(globalThis.fetch).toBe(before);
    expect(warnings).toHaveLength(2);
  });

  it("is idempotent and marks the wrapper", () => {
    const first = captureFetch();
    const second = captureFetch();
    const firstUninstall = installEgressBridge({
      targets: [target()],
      ideOrigin: IDE_ORIGIN,
      fetchImpl: first.impl,
    });
    const bridge = globalThis.fetch;
    expect((bridge as { [EGRESS_BRIDGE_MARKER]?: boolean })[EGRESS_BRIDGE_MARKER]).toBe(true);

    const secondUninstall = installEgressBridge({
      targets: [target()],
      ideOrigin: IDE_ORIGIN,
      fetchImpl: second.impl,
    });
    expect(globalThis.fetch).toBe(bridge);

    secondUninstall();
    expect(globalThis.fetch).toBe(bridge);
    firstUninstall();
    expect(globalThis.fetch).toBe(first.impl);
  });

  it("restores the original only while the global still owns the bridge", () => {
    const { impl } = captureFetch();
    const uninstall = installEgressBridge({
      targets: [target()],
      ideOrigin: IDE_ORIGIN,
      fetchImpl: impl,
    });
    globalThis.fetch = replacementFetch;
    uninstall();

    expect(globalThis.fetch).toBe(replacementFetch);
  });
});
