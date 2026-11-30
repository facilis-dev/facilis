// #265 (D-231): a preview call starts the app instead of asking the user to press Run.
//
// "The project is not running" used to end a verification loop: the model had to spend a user
// round trip per check, and a turn that skipped verification guessed. The first preview call of
// a tab now starts the dev server the way the Run control does and waits for the preview to
// answer. Three states stay in the model's hands on purpose: the user stopped the server, the
// last run died, and a start that never answered — all of them are data, never a restart.

import type { DevServerStatus } from "@/vv/dev-server-status";
import type { PtcJson } from "./ptc/protocol";

/**
 * How long a start gets before the call reports "still starting": the preview proxy's own wait
 * (#248 / D-227), which also leaves room for the tool's work inside a program's 30 s budget.
 */
export const PREVIEW_START_TIMEOUT_MS = 15_000;
const POLL_MS = 250;

/** What a start needs from the IDE: the open project and its dev server. */
export interface PreviewStartHost {
  /** The app is running and its preview frame is mounted. */
  available(): boolean;
  /** The project folder the preview belongs to, or null when no project is open. */
  root(): string | null;
  status(root: string): DevServerStatus;
  /** Start the dev server exactly like the Run control (the framework gate included). */
  start(root: string): void;
}

export interface PreviewStartOptions {
  /** Budget for the app to answer; defaults to PREVIEW_START_TIMEOUT_MS. */
  timeoutMs?: number;
  pollMs?: number;
  /** Injected so the tests drive the wait without real timers. */
  now?(): number;
  sleep?(ms: number): Promise<void>;
}

export interface PreviewStart {
  /** Null when the preview can be used, or the reason as data when it cannot. */
  ensureRunning(): Promise<PtcJson | null>;
}

function refusal(status: DevServerStatus): PtcJson {
  if (status.phase === "stopped") {
    return {
      available: false,
      phase: status.phase,
      reason:
        "the dev server is not running (" +
        (status.detail ?? "stopped earlier") +
        "): ask the user to Run it, then retry",
    };
  }
  return {
    available: false,
    phase: status.phase,
    reason: "the dev server did not start: " + (status.detail ?? "unknown cause"),
  };
}

function stillStarting(seconds: number): PtcJson {
  return {
    available: false,
    phase: "starting",
    reason:
      "the app is still starting: the dev server has not answered in " +
      seconds +
      " s; retry, a first install can take longer",
  };
}

export function createPreviewStart(
  host: PreviewStartHost,
  options: PreviewStartOptions = {},
): PreviewStart {
  const timeoutMs = options.timeoutMs ?? PREVIEW_START_TIMEOUT_MS;
  const pollMs = options.pollMs ?? POLL_MS;
  const now = options.now ?? (() => Date.now());
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // Run is asked for once per tab: a second program of the same turn (or a later one) must not
  // boot the dev server again behind the user's back, and concurrent calls share the attempt.
  let asked = false;
  let inflight: Promise<PtcJson | null> | null = null;

  /** Poll until the preview answers, the start fails, or the budget runs out. */
  async function waitForPreview(root: string, startedAt: number): Promise<PtcJson | null> {
    for (;;) {
      if (host.available()) return null;
      const status = host.status(root);
      if (status.phase === "stopped" || status.phase === "failed") return refusal(status);
      if (now() - startedAt >= timeoutMs) {
        return stillStarting(Math.round(timeoutMs / 1000));
      }
      await sleep(pollMs);
    }
  }

  async function attempt(): Promise<PtcJson | null> {
    const root = host.root();
    if (root === null) {
      return {
        available: false,
        phase: "never-started",
        reason: "no project folder is open: open one, then retry",
      };
    }
    const status = host.status(root);
    // A stopped server and a failed run are the user's to restart, not the model's.
    if (status.phase === "stopped" || status.phase === "failed") return refusal(status);
    if (status.phase === "starting") return waitForPreview(root, now());
    if (asked) {
      // The Run asked for earlier never became a server (a project with no dev command).
      return {
        available: false,
        phase: status.phase,
        reason:
          "the IDE already started this project once in this tab and no preview came up: ask " +
          "the user to Run it, then retry",
      };
    }
    asked = true;
    const startedAt = now();
    host.start(root);
    return waitForPreview(root, startedAt);
  }

  return {
    ensureRunning() {
      if (host.available()) return Promise.resolve(null);
      if (inflight !== null) return inflight;
      inflight = attempt().finally(() => {
        inflight = null;
      });
      return inflight;
    },
  };
}
