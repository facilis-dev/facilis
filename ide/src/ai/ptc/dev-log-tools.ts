// The dev_logs handler (#258, D-236): the dev server's own output, read-only.
//
// The arguments come from a sandboxed program, so the line count is validated here; the seam
// owns the byte cap, the redaction and the "nothing to read" answer. There is no restart or
// kill: the user's Run control stays the only thing that starts or stops a dev server.

import { DEV_LOG_MAX_LINES, type DevLogAccess } from "../dev-log-access";
import { optionalInteger } from "./args";
import type { PtcJson } from "./protocol";

type Args = Record<string, unknown>;
export type DevLogHandler = (args: Args) => Promise<PtcJson>;

/** The host carries the seam only when the IDE has a terminal session to read. */
export interface DevLogToolHost {
  readonly devLogs?: DevLogAccess;
}

/** `lines` absent = a readable default; the advertised cap is the seam's ceiling. */
const DEFAULT_LINES = 120;

export function createDevLogHandlers(access: DevLogAccess): Record<string, DevLogHandler> {
  return {
    async dev_logs(args) {
      const lines = optionalInteger(args, "lines", 1, DEV_LOG_MAX_LINES) ?? DEFAULT_LINES;
      const tail = access.tail(lines);
      return tail === null
        ? { running: false, lines: [], truncated: false }
        : { running: tail.running, lines: tail.lines, truncated: tail.truncated };
    },
  };
}
