import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PreviewRecovery, previewFrameIsBlank, RECOVERY_FIRST_MS } from "./preview-recovery";

const frameAt = (location: { protocol: string; pathname: string; search: string }) =>
  ({ contentWindow: { location } }) as unknown as HTMLIFrameElement;

const blankFrame = () => frameAt({ protocol: "about:", pathname: "blank", search: "" });
const liveFrame = () => frameAt({ protocol: "http:", pathname: "/bills", search: "" });

// Reading a committed cross-origin document throws: that is the app, not a placeholder.
const crossOriginFrame = () =>
  ({
    get contentWindow(): never {
      throw new Error("SecurityError");
    },
  }) as unknown as HTMLIFrameElement;

describe("previewFrameIsBlank", () => {
  it("treats about:blank and browser error pages as placeholders", () => {
    expect(previewFrameIsBlank(blankFrame())).toBe(true);
    expect(
      previewFrameIsBlank(frameAt({ protocol: "chrome-error:", pathname: "/", search: "" })),
    ).toBe(true);
  });

  it("treats a committed document as the app", () => {
    expect(previewFrameIsBlank(liveFrame())).toBe(false);
    expect(previewFrameIsBlank(crossOriginFrame())).toBe(false);
    expect(previewFrameIsBlank(undefined)).toBe(false);
  });
});

describe("PreviewRecovery", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("retries a restart reload stuck on a placeholder, then gives up", () => {
    const attempts: number[] = [];
    const recovery = new PreviewRecovery((_tabId, attempt) => attempts.push(attempt));
    recovery.arm("pv1", () => true);
    vi.advanceTimersByTime(RECOVERY_FIRST_MS);
    expect(attempts).toEqual([1]);
    vi.advanceTimersByTime(2500);
    expect(attempts).toEqual([1, 2]);
    vi.advanceTimersByTime(5000);
    expect(attempts).toEqual([1, 2, 3]);
    // Bounded: a preview that never answers settles instead of reloading forever.
    vi.advanceTimersByTime(60000);
    expect(attempts).toEqual([1, 2, 3]);
  });

  it("does not retry once the frame committed the app", () => {
    const attempts: number[] = [];
    const recovery = new PreviewRecovery((_tabId, attempt) => attempts.push(attempt));
    let blank = true;
    recovery.arm("pv1", () => blank);
    blank = false;
    vi.advanceTimersByTime(60000);
    expect(attempts).toEqual([]);
  });

  it("stops watching when the frame reports a real document", () => {
    const attempts: number[] = [];
    const recovery = new PreviewRecovery((_tabId, attempt) => attempts.push(attempt));
    recovery.arm("pv1", () => true);
    recovery.noteLoad("pv1", false);
    vi.advanceTimersByTime(60000);
    expect(attempts).toEqual([]);
  });

  it("keeps watching when the load was another placeholder", () => {
    const attempts: number[] = [];
    const recovery = new PreviewRecovery((_tabId, attempt) => attempts.push(attempt));
    recovery.arm("pv1", () => true);
    recovery.noteLoad("pv1", true);
    vi.advanceTimersByTime(RECOVERY_FIRST_MS);
    expect(attempts).toEqual([1]);
  });

  it("re-arms with a fresh budget after a second restart", () => {
    const attempts: number[] = [];
    const recovery = new PreviewRecovery((_tabId, attempt) => attempts.push(attempt));
    recovery.arm("pv1", () => true);
    vi.advanceTimersByTime(5000); // two retries
    expect(attempts).toEqual([1, 2]);
    recovery.arm("pv1", () => true);
    vi.advanceTimersByTime(RECOVERY_FIRST_MS);
    expect(attempts).toEqual([1, 2, 1]);
  });

  it("forgets every tab on clear", () => {
    const attempts: string[] = [];
    const recovery = new PreviewRecovery((tabId) => attempts.push(tabId));
    recovery.arm("pv1", () => true);
    recovery.clear();
    vi.advanceTimersByTime(60000);
    expect(attempts).toEqual([]);
  });
});
