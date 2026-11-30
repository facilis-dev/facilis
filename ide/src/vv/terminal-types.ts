// The terminal panel's shared shapes (D-042): terminal-session.ts owns the behaviour, these
// are the contracts the controller's snapshot, the panel host and the tests agree on.
//
// Split out of terminal-session.ts, which is at the file-length limit (#258).

import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import type { TerminalLog } from "./terminal-log";
import type { UiTheme } from "./terminal-theme";

export interface TerminalMeta {
  id: string;
  label: string;
  kind: "console" | "shell";
  alive: boolean;
}

/** One xterm tab: its terminal, fit addon and Process Worker state. */
export interface TermEntry {
  term: Terminal;
  fit: FitAddon;
  kind: "console" | "shell";
  label: string;
  demo: string | null;
  cwd: string | null;
  run: string | null; // explicit VV_RUN (created/opened project run shells)
  pid: number | null;
  alive: boolean;
  started: boolean;
  opened: boolean;
  openedAt: number;
  pendingInput: string[];
  /** The rendered output's tail, for the read-only dev-log tool (#258, D-236). */
  log: TerminalLog;
}

/** A snapshot patch owned by the terminal panel. */
export interface TerminalPatch {
  terminals?: TerminalMeta[];
  activeTermId?: string | null;
  panelTab?: "console" | "terminal" | "ports";
  panelCollapsed?: boolean;
}

/** What the terminal runtime needs from the controller. */
export interface TerminalHost {
  patch(patch: TerminalPatch): void;
  activeTermId(): string | null;
  panelTab(): "console" | "terminal" | "ports";
  activeFolderRoot(): string | null;
  theme(): UiTheme;
}
