// The failed-run rows must hand the cause to the human (and to a headless trace capture)
// without a click: the status line carries the typed kind and a one-line cause, the row opens
// by default, and a redacted secret never reaches the markup. ide/ ships no jsdom, so this
// renders the timeline to a string like the other UI tests.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { initI18n, setLocale, t } from "@/i18n";
import { completeTraceRun } from "@/ai/chat-trace";
import type { PtcRunResult } from "@/ai/ptc/protocol";
import type { ChatActivity } from "@/ai/types";
import { ChatTraceView, RUN_CAUSE_CHARS, runCause } from "./ChatTraceView";

const PROGRAM = "return await tools.list_files({ dir: 'src' });";

function result(overrides: Partial<PtcRunResult> = {}): PtcRunResult {
  return {
    ok: true,
    value: { files: 2 },
    toolCalls: 1,
    elapsedMs: 7,
    trace: [{ name: "list_files", args: '{"dir":"src"}', ok: true, durationMs: 3, bytes: 12 }],
    ...overrides,
  };
}

function runRows(failedMessage: string): ChatActivity[] {
  return [
    ...completeTraceRun(
      [],
      result({ ok: false, value: undefined, error: { kind: "exception", message: failedMessage } }),
      PROGRAM,
    ),
    ...completeTraceRun([], result(), PROGRAM),
  ];
}

function render(failedMessage: string): string {
  return renderToStaticMarkup(
    <ChatTraceView trace={runRows(failedMessage)} exploring={null} reasoning={null} />,
  );
}

beforeEach(() => {
  initI18n();
  setLocale("en");
});

describe("chat trace failed runs", () => {
  it("shows the kind and the cause without interaction, and opens only the failed row", () => {
    const html = render("TypeError: bills is undefined\n  at program:3:1");
    expect(html).toContain(t("chat.trace.failed", { kind: "exception" }));
    expect(html).toContain("TypeError: bills is undefined at program:3:1");
    // The failed row (first) is open, the successful one (second) stays collapsed.
    const rows = html.split("<details");
    expect(rows[1]).toMatch(/^[^>]*\bopen\b/);
    expect(rows[2]).not.toMatch(/^[^>]*\bopen\b/);
  });

  it("renders the redacted message and never the secret", () => {
    const html = render("refused: API_KEY=sk-live-abc123");
    expect(html).toContain("[redacted]");
    expect(html).not.toContain("sk-live-abc123");
  });

  it("keeps the one-line cause compact: newlines collapse and the text is capped", () => {
    expect(runCause(undefined)).toBe("");
    expect(runCause({ kind: "exception", message: "a\n b\t" })).toBe(" · a b");
    const capped = runCause({ kind: "exception", message: "x".repeat(RUN_CAUSE_CHARS + 40) });
    expect(capped).toHaveLength(RUN_CAUSE_CHARS + 3);
    expect(capped.endsWith("…")).toBe(true);
  });
});
