// Behavior of the injected preview capability runtime, exercised with the real body source in
// a sandbox that stands in for the preview document and its parent window (the pattern of
// dev-metrics-client.test.ts).
import { describe, expect, it } from "vitest";

import {
  PREVIEW_CAPABILITY_CLIENT_BODY,
  PREVIEW_CAPABILITY_CLIENT_SOURCE,
  PREVIEW_CAPABILITY_MARKER,
} from "./preview-capability-client.ts";

interface Report {
  kind: string;
  outcome: string;
  reason: string;
  at: string;
}
type MessageListener = (event: { source: unknown; data: unknown }) => void;

const report: Report = {
  kind: "camera",
  outcome: "granted",
  reason: "Scan the QR code",
  at: "2026-12-18T22:00:00.000Z",
};

function sandbox(options: { standalone?: boolean } = {}) {
  const posted: unknown[] = [];
  let listener: MessageListener | undefined;
  let observe: ((report: Report) => void) | undefined;
  const parent = { postMessage: (message: unknown) => posted.push(message) };
  const win: Record<string, unknown> = {
    addEventListener: (type: string, fn: MessageListener) => {
      if (type === "message") listener = fn;
    },
  };
  win.parent = options.standalone ? win : parent;
  const install = () => {
    new Function("window", "observeClientCapabilityOutcomes", PREVIEW_CAPABILITY_CLIENT_BODY)(
      win,
      (callback: (report: Report) => void) => {
        observe = callback;
        return () => {};
      },
    );
  };
  install();
  const init = (kernelToken: unknown, source: unknown = parent) =>
    listener?.({ source, data: { type: "facilis:client-capability-init", kernelToken } });
  const emit = (entry: Report) => observe?.(entry);
  return { win, posted, init, emit, install };
}

describe("preview capability runtime", () => {
  it("carries the production-grep marker and imports the core outcome channel", () => {
    expect(PREVIEW_CAPABILITY_CLIENT_SOURCE).toContain(PREVIEW_CAPABILITY_MARKER);
    expect(PREVIEW_CAPABILITY_CLIENT_SOURCE).toContain(
      'import { observeClientCapabilityOutcomes } from "@facilis.dev/core/client";',
    );
  });

  it("greets the parent once and is idempotent on re-install", () => {
    const s = sandbox();
    expect(s.posted).toEqual([{ type: "facilis:client-capability-hello" }]);
    s.install();
    expect(s.posted).toHaveLength(1);
  });

  it("posts nothing before the parent hands over the boot token", () => {
    const s = sandbox();
    s.emit(report);
    expect(s.posted).toEqual([{ type: "facilis:client-capability-hello" }]);
  });

  it("ignores a token from any window other than the parent", () => {
    const s = sandbox();
    s.init("tok-123", {});
    s.emit(report);
    expect(s.posted).toHaveLength(1);
  });

  it("posts each outcome with the boot token once the parent initializes it", () => {
    const s = sandbox();
    s.init("");
    s.init(42);
    s.init("tok-123");
    s.emit(report);
    expect(s.posted).toEqual([
      { type: "facilis:client-capability-hello" },
      { type: "facilis:client-capability", kernelToken: "tok-123", outcome: report },
    ]);
  });

  it("stays silent when the preview is standalone (no parent frame)", () => {
    const s = sandbox({ standalone: true });
    s.emit(report);
    expect(s.posted).toEqual([]);
    expect(s.win.__facilisClientCapability).toEqual({ active: true });
  });
});
