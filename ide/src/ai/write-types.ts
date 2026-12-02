// Git safety types for the AI's incremental source writes (D-181).
//
// Split out of types.ts (which is at the 300-line limit): the chat session, the write tools
// and the GitSafety seam all agree on these shapes, so they live beside the chat types and
// are re-exported from types.ts for the existing importers.

/** One entry of the clean-tree gate's change list. */
export interface ChatGitChange {
  path: string;
  letter: "A" | "M" | "D" | "U";
}

/** Why the git gate refused to let the AI write; the chat pauses for the user's choice. */
export type ChatGitGateFailure =
  | { code: "no-repo" }
  | { code: "no-head" }
  | { code: "dirty-tree"; changes: readonly ChatGitChange[] };

/** The pending clean-tree gate, as the chat card renders it. */
export interface ChatGitGateState {
  failure: ChatGitGateFailure;
  /** The generated commit message the card pre-fills; the user may edit it before committing. */
  message: string;
  /** The summarizer call is running: the card waits for the generated message. */
  generating: boolean;
  /** A commit attempt failed (for example no git identity); shown under the buttons. */
  error: string | null;
}

/**
 * A destructive write held for the user's confirmation (D-193): rule 15's wording, plus every
 * file the held write — one file, or a write_files batch — would land.
 */
export interface BatchSchemaConfirmation {
  /** Rule 15's own wording, e.g. `drops column "todos.title"`. */
  changes: readonly string[];
  /** Every path the confirmation releases; the card lists them. */
  paths: readonly string[];
}

/** One file a journal record wrote (the git-changes footer and Undo read these). */
export interface ChatTurnFileWrite {
  path: string;
  action: "create" | "update" | "delete";
  added: number;
  removed: number;
}

/**
 * One journal record: ONE tool call. `write_file`/`delete_file` journal one file;
 * `write_files` journals its whole batch as one record, because the batch is one atomic write
 * (#263): Undo is one action and the footer counts the call once, while every file it wrote
 * stays visible.
 */
export interface ChatTurnWrite {
  /** The files this call wrote, in patch order; never empty. */
  files: readonly ChatTurnFileWrite[];
  /** The call drops a table or a column (rule 15); the footer must keep saying so. */
  destructive: boolean;
}

/** The clean-tree gate result: HEAD to undo to, or the reason the AI may not write. */
export type GitGate = { ok: true; head: string } | { ok: false; failure: ChatGitGateFailure };

/**
 * Git safety for AI source writes (D-181): a clean tree with HEAD before the first write of
 * a turn, and a restore path for the turn's writes. The IDE implements it over Source
 * Control's own sessions; the chat and the write tool only see this contract.
 */
export interface GitSafety {
  /** HEAD plus a clean working tree, or why the AI may not write. */
  gate(): Promise<GitGate>;
  /** Stage everything and commit it with the user's message (the card's "commit and continue"). */
  commitAll(message: string): Promise<{ ok: true } | { ok: false; error: string }>;
  /** The uncommitted diff (staged and unstaged), for the generated commit summary; "" when unknown. */
  diff?(): Promise<string>;
  /** Initialize the repository for a project that has none. */
  init(): Promise<{ ok: true } | { ok: false; error: string }>;
  /** Restore the given project paths from HEAD (the turn's Undo). */
  restore(paths: readonly string[]): Promise<{ ok: boolean; errors: string[] }>;
}
