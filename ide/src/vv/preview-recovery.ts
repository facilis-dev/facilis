// Bounded recovery for a preview reload that lands while its dev server is
// restarting (#248).
//
// A navigation the kernel never answers keeps the frame on `about:blank`: the pane
// stays empty, and Reload re-issues the same blocked request. Only a RESTART arms
// recovery — a first navigation may be a slow Vite compile (optimizeDeps), and
// retrying that would turn one slow load into a reload loop. Retries are bounded
// and back off, so a preview that never answers settles instead of reloading
// forever.

import { previewPathFromLocation } from "./preview-url";

/** How long a restart reload may sit on a placeholder document before the first retry. */
export const RECOVERY_FIRST_MS = 2500;
/** Further waits before retries 2 and 3, then it gives up (never a reload loop). */
const RECOVERY_BACKOFF_MS = [2500, 5000] as const;
const RECOVERY_MAX_RETRIES = RECOVERY_BACKOFF_MS.length + 1;

/** True when the frame shows a placeholder instead of the app: `about:blank` between
 *  two navigations, or a browser error page. A document that cannot be read is a
 *  committed cross-origin app (reading it throws), and a detached frame is nobody's
 *  problem here. */
export function previewFrameIsBlank(frame: HTMLIFrameElement | undefined): boolean {
  try {
    const loc = frame?.contentWindow?.location;
    return loc !== undefined && previewPathFromLocation(loc) === null;
  } catch {
    return false;
  }
}

export class PreviewRecovery {
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();
  /** Re-issues one tab's navigation: the preview session bumps its nonce. */
  private readonly retry: (tabId: string, attempt: number) => void;

  constructor(retry: (tabId: string, attempt: number) => void) {
    this.retry = retry;
  }

  /** A dev-server restart reloaded this tab: watch for a frame that stays blank. */
  arm(tabId: string, isBlank: () => boolean): void {
    this.disarm(tabId);
    this.wait(tabId, 1, isBlank);
  }

  /** The frame loaded a document: a real one ends recovery, a placeholder changes nothing. */
  noteLoad(tabId: string, blank: boolean): void {
    if (!blank) this.disarm(tabId);
  }

  disarm(tabId: string): void {
    const timer = this.pending.get(tabId);
    if (timer !== undefined) clearTimeout(timer);
    this.pending.delete(tabId);
  }

  /** The frame went away (tab closed, panel unmounted): stop watching it. */
  clear(): void {
    // Deleting the current entry while iterating a Map is well-defined.
    for (const tabId of this.pending.keys()) this.disarm(tabId);
  }

  private wait(tabId: string, attempt: number, isBlank: () => boolean): void {
    const delay = attempt === 1 ? RECOVERY_FIRST_MS : RECOVERY_BACKOFF_MS[attempt - 2];
    const timer = setTimeout(() => {
      this.pending.delete(tabId);
      if (!isBlank()) return; // the app committed while we waited
      this.retry(tabId, attempt);
      if (attempt < RECOVERY_MAX_RETRIES) this.wait(tabId, attempt + 1, isBlank);
    }, delay);
    this.pending.set(tabId, timer);
  }
}
