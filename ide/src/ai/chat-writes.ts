// The IDE's incremental write engine for AI source edits (D-181, #263).
//
// The model writes source through tools instead of returning a whole-file patch set: every
// call is validated by the §9.3 rules against the project as THIS turn has rewritten it (the
// overlay), written through applyPatch, and journaled. A clean git tree with HEAD is the
// consent for the turn — the first write gates on it and Undo restores the journal from HEAD.
// Findings are data the model repairs; an analyzer outage ends the turn instead, since the
// model cannot fix the validator's plumbing.
//
// write_files sends several files as ONE patch set: one validator pass (the files see each
// other), all-or-nothing application, one journal record and one gate. A write — single or
// batch — that drops a table or a column pauses the turn for the user's confirmation (D-193):
// the tool answers "confirmation required" and writes nothing, the session asks, and only a
// confirmed write is applied and recorded for the dev boot. A write that DECLARES a
// non-standard capability pauses the same way (D-226): the user sees the capability, the
// snippet and the generated reason, may reword the reason, and only a confirmed patch is
// written. The engine owns both pending states because a second call must not land while a
// card is open.

import type { FilePatch, SurfaceRequest } from "@facilis.dev/ai";

import { applyPatch } from "@/facilis/apply-patch";

import { commitBatch, type BatchWriteDeps, type BatchWriteRequest } from "./chat-write-batch";
import { editFileIn, validateWriteIn, type EditDeps } from "./chat-edit";
import { applyConfirmedWrite, type ApplyConfirmedDeps } from "./chat-write-confirm";
import { createWriteTurnState } from "./chat-write-state";
import { beforeImage, type PersistDeps } from "./chat-write-persist";
import {
  finding,
  findingsOutcome,
  type BatchSchemaConfirmation,
  type ChatWritesHost,
  type WriteDryRun,
  type WriteFilesOutcome,
  type WriteOutcome,
} from "./chat-write-types";
import { asSingleOutcome } from "./chat-write-single";
import { applySurfaceReasons } from "./surface-reason";
import type { ChatGitGateFailure, ChatTurnWrite } from "./types";

export type {
  BatchSchemaConfirmation,
  BatchWriteFile,
  ChatWritesHost,
  WriteDryRun,
  WriteFilesOutcome,
  WriteFindings,
  WriteGitRefusal,
  WriteOutcome,
  WriteSchemaConfirmation,
  WriteSuccess,
  WriteSurfaceConfirmation,
} from "./chat-write-types";

/** The per-call content cap, shared with the batch's preflight (D-181/#262/#263). */
export { MAX_WRITE_CHARS } from "./chat-write-types";
export type { BatchWriteRequest } from "./chat-write-batch";

export interface ChatWrites {
  /** Reset the turn: journal, overlay, the gate cache, the confirmation and the outage. */
  beginTurn(): void;
  writeFile(path: string, content: string, signal?: AbortSignal): Promise<WriteOutcome>;
  deleteFile(path: string, signal?: AbortSignal): Promise<WriteOutcome>;
  /** Replace an exact fragment of one file; the same commit path as writeFile (#262). */
  editFile(
    path: string,
    find: string,
    replace: string,
    all?: boolean,
    signal?: AbortSignal,
  ): Promise<WriteOutcome>;
  /** The findings a write would produce; nothing is written, journaled or gated (#262). */
  validateWrite(path: string, content: string, signal?: AbortSignal): Promise<WriteDryRun>;
  /** Several files as ONE atomic write: validated once, applied all-or-nothing (#263). */
  writeFiles(files: readonly BatchWriteRequest[], signal?: AbortSignal): Promise<WriteFilesOutcome>;
  turnWrites(): readonly ChatTurnWrite[];
  /** The pending gate failure, returned once (the turn loop pauses on it). */
  takeGateFailure(): ChatGitGateFailure | null;
  /** The destructive write waiting for confirmation, or null (the turn loop pauses on it). */
  takeSchemaConfirmation(): BatchSchemaConfirmation | null;
  /** The user confirmed: validate and apply the write the turn paused on. */
  applyPending(): Promise<WriteOutcome | WriteFilesOutcome>;
  /** The declaration write waiting for the user's confirmation, or null. */
  takeSurfaceConfirmation(): { requests: readonly SurfaceRequest[] } | null;
  /** The user confirmed: revalidate with confirmedSurface and write the (reason-edited) set. */
  applyPendingSurface(
    editedReasons?: Readonly<Record<string, string>>,
  ): Promise<WriteOutcome | WriteFilesOutcome>;
  /** The user declined: forget the pending declaration write; nothing reaches the disk. */
  discardPendingSurface(): void;
  /** The validator could not run: the turn must end as an outage, not a repair round. */
  outage(): boolean;
  undoTurn(): Promise<{ ok: boolean; errors: string[] }>;
}

export interface ChatWritesDeps {
  /** Injected by the tests; the kernel-bridge writer in the IDE. */
  apply?: typeof applyPatch;
}

export function createChatWrites(host: ChatWritesHost, deps: ChatWritesDeps = {}): ChatWrites {
  const apply = deps.apply ?? applyPatch;
  const state = createWriteTurnState(host);
  let journal: ChatTurnWrite[] = [];
  let overlay: FilePatch[] = [];

  const persistDeps: PersistDeps = {
    bridge: host.bridge,
    apply,
    manifestBase: () => host.manifestBase(),
    record(record, patches) {
      journal.push(record);
      overlay = [...overlay, ...patches];
    },
  };

  // Both confirmations revalidate against the project as it is now and journal the same way.
  const confirmDeps: ApplyConfirmedDeps = {
    host,
    overlay: () => overlay,
    before: (path) => beforeImage(host, overlay, path),
    persist: persistDeps,
    markOutage: state.markOutage,
  };

  function beginTurn(): void {
    journal = [];
    overlay = [];
    state.beginTurn();
  }

  /** True when the path exists in the project or was already written this turn. */
  function existsInTurn(path: string): boolean {
    const written = overlay.some((entry) => entry.path === path && entry.action !== "delete");
    return written || host.files().includes(path);
  }

  function batchDeps(signal: AbortSignal | undefined): BatchWriteDeps {
    return {
      host,
      persist: persistDeps,
      signal,
      overlay: () => overlay,
      pending: state.pendingRefusal,
      gate: state.gate,
      pauseSchema: state.pauseSchema,
      pauseSurface: state.pauseSurface,
      markOutage: state.markOutage,
    };
  }

  function writeFiles(
    files: readonly BatchWriteRequest[],
    signal?: AbortSignal,
  ): Promise<WriteFilesOutcome> {
    return commitBatch(batchDeps(signal), files);
  }

  /** A one-file tool call is a batch of one; its result keeps the single-file shape. */
  async function commitOne(
    path: string,
    request: BatchWriteRequest,
    signal: AbortSignal | undefined,
  ): Promise<WriteOutcome> {
    return asSingleOutcome(await writeFiles([request], signal), path);
  }

  /** edit_file's seam: the surgical edit is a batch of one, so its commit is the same path. */
  function commit(
    path: string,
    action: FilePatch["action"],
    content: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<WriteOutcome> {
    if (action === "delete") return commitOne(path, { path, delete: true }, signal);
    return commitOne(path, { path, content: content ?? "" }, signal);
  }

  const editDeps: EditDeps = {
    host,
    overlay: () => overlay,
    exists: existsInTurn,
    current: (path) => beforeImage(host, overlay, path),
    commit,
  };

  function missingConfirmation(kind: "schema-confirmation" | "surface-confirmation") {
    const what =
      kind === "schema-confirmation" ? "No destructive write" : "No surface declaration";
    return findingsOutcome("", [
      finding(kind, "", what + " is waiting for confirmation.", "Retry the write."),
    ]);
  }

  return {
    beginTurn,
    writeFile(path, content, signal) {
      return commitOne(path, { path, content }, signal);
    },
    deleteFile(path, signal) {
      return commitOne(path, { path, delete: true }, signal);
    },
    editFile(path, find, replace, all = false, signal) {
      return editFileIn(editDeps, path, find, replace, all, signal);
    },
    validateWrite(path, content, signal) {
      return validateWriteIn(editDeps, path, content, signal);
    },
    writeFiles,
    turnWrites: () => journal,
    takeGateFailure: state.takeGate,
    takeSchemaConfirmation: state.schemaCard,
    async applyPending() {
      const pending = state.takeConfirm();
      if (pending === null) return missingConfirmation("schema-confirmation");
      const outcome = await applyConfirmedWrite(confirmDeps, {
        patches: pending.patches,
        changes: pending.changes,
      });
      return pending.patches.length === 1
        ? asSingleOutcome(outcome, pending.patches[0]?.path ?? "")
        : outcome;
    },
    takeSurfaceConfirmation() {
      // A peek, not a take: the pause decision (apply or discard) still needs the patches.
      const pending = state.peekSurface();
      return pending === null ? null : { requests: pending.requests };
    },
    async applyPendingSurface(editedReasons = {}) {
      const pending = state.takeSurface();
      if (pending === null) return missingConfirmation("surface-confirmation");
      const outcome = await applyConfirmedWrite(confirmDeps, {
        patches: pending.patches.map((patch) =>
          applySurfaceReasons(patch, pending.requests, editedReasons),
        ),
        confirmedSurface: true,
      });
      return pending.patches.length === 1
        ? asSingleOutcome(outcome, pending.patches[0]?.path ?? "")
        : outcome;
    },
    discardPendingSurface: state.discardSurface,
    outage: state.outage,
    async undoTurn() {
      // Only paths the journal actually wrote: a refused call left nothing to restore.
      const paths = [...new Set(journal.flatMap((record) => record.files.map((file) => file.path)))];
      journal = [];
      overlay = [];
      if (paths.length === 0) return { ok: true, errors: [] };
      return host.safety.restore(paths);
    },
  };
}
