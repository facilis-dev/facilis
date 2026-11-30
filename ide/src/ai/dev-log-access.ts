// The dev-server log facade (#258, D-236): the tail of the output the IDE's run terminal
// already renders. Read-only, bounded and redacted here, so the tool handler stays dumb.
//
// A failure is DATA: no project, no kernel or no run gives null, and the handler reports
// { running: false, lines: [] } instead of throwing — the model reads "nothing to read".
//
// Bounded before redaction and capped again by the tool contract: 200 lines and 32 KB.

import { redactSecrets } from "./ptc/policy";

/** The line cap the tool advertises; the byte window lives beside it. */
export const DEV_LOG_MAX_LINES = 200;
const MAX_CHARS = 32_000;

export interface DevLogTail {
  /** The dev server's process (the run terminal) is alive. */
  running: boolean;
  lines: string[];
  /** Older output exists beyond this tail. */
  truncated: boolean;
}

export interface DevLogAccess {
  /** The active project's dev-server tail; null when nothing ran or the kernel is down. */
  tail(maxLines: number): DevLogTail | null;
}

/** What the access needs from the host: the run terminal's bytes, nothing else. */
export interface DevLogSource {
  /** The open project's absolute root, or null when no project is open. */
  root(): string | null;
  /** False before the kernel is online and after a boot failure: nothing ran. */
  kernelReady(): boolean;
  tail(root: string, maxLines: number, maxChars: number): DevLogTail | null;
}

export function createDevLogAccess(source: DevLogSource): DevLogAccess {
  return {
    tail(maxLines) {
      const root = source.root();
      if (root === null || !source.kernelReady()) return null;
      const tail = source.tail(root, Math.min(maxLines, DEV_LOG_MAX_LINES), MAX_CHARS);
      if (tail === null) return null;
      return {
        running: tail.running,
        // Redact the joined tail, not line by line: a private-key block spans lines.
        lines: redactSecrets(tail.lines.join("\n")).split("\n"),
        truncated: tail.truncated,
      };
    },
  };
}
