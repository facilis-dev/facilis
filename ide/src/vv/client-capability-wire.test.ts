import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ClientCapabilityReport } from "@facilis.dev/core/client";
import type { KernelBridge } from "./kernel";
import {
  CLIENT_CAPABILITY_HELLO_MESSAGE,
  CLIENT_CAPABILITY_INIT_MESSAGE,
  CLIENT_CAPABILITY_MESSAGE,
  handleClientCapabilityMessage,
  parseClientCapabilityOutcome,
  wirePreviewClientCapabilities,
} from "./client-capability-wire";

const ORIGIN = "http://localhost:5173";
const TOKEN = "tok-123";

const frameA = {} as MessageEventSource;
const frameB = {} as MessageEventSource;
const frameSource = new Map<MessageEventSource, string>([
  [frameA, "tab-a"],
  [frameB, "tab-b"],
]);

const report: ClientCapabilityReport = {
  kind: "camera",
  outcome: "granted",
  reason: "Scan the QR code",
  at: "2026-12-18T22:00:00.000Z",
};

function makeView() {
  const recorded: { tabId: string; report: ClientCapabilityReport }[] = [];
  return {
    recorded,
    view: {
      tabIdForSource: (source: MessageEventSource | null) =>
        source === null ? null : (frameSource.get(source) ?? null),
      record: (tabId: string, report: ClientCapabilityReport) => recorded.push({ tabId, report }),
    },
  };
}

const session = {
  token: TOKEN,
  isTrustedOrigin: (origin: string) => origin === ORIGIN,
};

const outcomeData = (overrides: Record<string, unknown> = {}) => ({
  type: CLIENT_CAPABILITY_MESSAGE,
  kernelToken: TOKEN,
  outcome: report,
  ...overrides,
});

describe("parseClientCapabilityOutcome", () => {
  it("keeps a valid v1 report", () => {
    expect(parseClientCapabilityOutcome(report)).toEqual(report);
  });

  it("rejects unknown vocabulary and malformed fields", () => {
    expect(parseClientCapabilityOutcome({ ...report, kind: "midi" })).toBeNull();
    expect(parseClientCapabilityOutcome({ ...report, outcome: "maybe" })).toBeNull();
    expect(parseClientCapabilityOutcome({ ...report, reason: "  " })).toBeNull();
    expect(parseClientCapabilityOutcome({ ...report, at: "not-a-date" })).toBeNull();
    expect(parseClientCapabilityOutcome({ ...report, at: 7 })).toBeNull();
    expect(parseClientCapabilityOutcome(null)).toBeNull();
    expect(parseClientCapabilityOutcome("camera")).toBeNull();
  });
});

describe("handleClientCapabilityMessage", () => {
  it("routes a valid outcome to the owning tab only", () => {
    const { recorded, view } = makeView();
    handleClientCapabilityMessage(
      { origin: ORIGIN, source: frameB, data: outcomeData() },
      view,
      session,
    );
    expect(recorded).toEqual([{ tabId: "tab-b", report }]);
  });

  it("ignores a message with a wrong origin", () => {
    const { recorded, view } = makeView();
    handleClientCapabilityMessage(
      { origin: "https://evil.example", source: frameA, data: outcomeData() },
      view,
      session,
    );
    expect(recorded).toEqual([]);
  });

  it("ignores a message from an unknown source window", () => {
    const { recorded, view } = makeView();
    handleClientCapabilityMessage(
      { origin: ORIGIN, source: {} as MessageEventSource, data: outcomeData() },
      view,
      session,
    );
    handleClientCapabilityMessage(
      { origin: ORIGIN, source: null, data: outcomeData() },
      view,
      session,
    );
    expect(recorded).toEqual([]);
  });

  it("ignores a wrong, missing or absent boot token", () => {
    const { recorded, view } = makeView();
    handleClientCapabilityMessage(
      { origin: ORIGIN, source: frameA, data: outcomeData({ kernelToken: "other" }) },
      view,
      session,
    );
    handleClientCapabilityMessage(
      { origin: ORIGIN, source: frameA, data: outcomeData({ kernelToken: 123 }) },
      view,
      session,
    );
    handleClientCapabilityMessage({ origin: ORIGIN, source: frameA, data: outcomeData() }, view, {
      ...session,
      token: null,
    });
    expect(recorded).toEqual([]);
  });

  it("ignores a bad outcome shape or an unrelated message type", () => {
    const { recorded, view } = makeView();
    handleClientCapabilityMessage(
      {
        origin: ORIGIN,
        source: frameA,
        data: outcomeData({ outcome: { ...report, kind: "midi" } }),
      },
      view,
      session,
    );
    handleClientCapabilityMessage(
      { origin: ORIGIN, source: frameA, data: { type: "something-else" } },
      view,
      session,
    );
    handleClientCapabilityMessage({ origin: ORIGIN, source: frameA, data: "text" }, view, session);
    expect(recorded).toEqual([]);
  });

  it("answers a hello from a known preview frame with the boot token", () => {
    const { view } = makeView();
    const posted: unknown[] = [];
    const sourceWithPost = {
      postMessage: (message: unknown) => posted.push(message),
    } as unknown as MessageEventSource;
    const mapped = {
      ...view,
      tabIdForSource: (source: MessageEventSource | null) =>
        source === sourceWithPost ? "tab-a" : null,
    };
    handleClientCapabilityMessage(
      { origin: ORIGIN, source: sourceWithPost, data: { type: CLIENT_CAPABILITY_HELLO_MESSAGE } },
      mapped,
      session,
    );
    expect(posted).toEqual([{ type: CLIENT_CAPABILITY_INIT_MESSAGE, kernelToken: TOKEN }]);

    handleClientCapabilityMessage(
      {
        origin: "https://evil.example",
        source: sourceWithPost,
        data: { type: CLIENT_CAPABILITY_HELLO_MESSAGE },
      },
      mapped,
      session,
    );
    handleClientCapabilityMessage(
      { origin: ORIGIN, source: frameA, data: { type: CLIENT_CAPABILITY_HELLO_MESSAGE } },
      mapped,
      session,
    );
    expect(posted).toHaveLength(1);
  });
});

describe("wirePreviewClientCapabilities", () => {
  type Handler = (event: { origin: string; source: unknown; data: unknown }) => void;
  const handlers = new Set<Handler>();
  const fakeWindow = {
    addEventListener: (type: string, fn: Handler) => {
      if (type === "message") handlers.add(fn);
    },
    removeEventListener: (type: string, fn: Handler) => {
      if (type === "message") handlers.delete(fn);
    },
  };
  const bridge = {
    mode: "same-origin",
    sameOriginPreviewUrl: () => "/preview/3000/?__vv_kernel=" + TOKEN,
  } as unknown as KernelBridge;
  const emit = (event: { origin: string; source: unknown; data: unknown }) => {
    for (const handler of Array.from(handlers)) handler(event);
  };

  beforeEach(() => {
    handlers.clear();
    (globalThis as Record<string, unknown>).window = fakeWindow;
    (globalThis as Record<string, unknown>).location = { origin: ORIGIN };
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
    delete (globalThis as Record<string, unknown>).location;
  });

  it("wires messages from the preview session and detaches cleanly", () => {
    const recorded: { tabId: string; report: ClientCapabilityReport }[] = [];
    const detach = wirePreviewClientCapabilities(
      { tabIdForSource: (source) => (source === frameA ? "tab-a" : null) },
      bridge,
      (tabId, entry) => recorded.push({ tabId, report: entry }),
    );
    emit({ origin: ORIGIN, source: frameA, data: outcomeData() });
    expect(recorded).toEqual([{ tabId: "tab-a", report }]);
    detach();
    emit({ origin: ORIGIN, source: frameA, data: outcomeData() });
    expect(recorded).toHaveLength(1);
  });
});
