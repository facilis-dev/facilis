// Applying one validated write SET (D-181, #263): the kernel applyPatch call, the journal
// record that makes it part of the turn, and the rollback that keeps a partial VFS failure
// from leaving a half-applied tree.
//
// One journal record per tool call, not per file: a write_files batch is one atomic write, so
// Undo (and the git-changes footer) treat it as one unit while its files stay visible. Split
// out of chat-writes.ts so the batch and the confirmed-write path persist identically.

import type { FilePatch, PatchContext, ValidationError, ValidationResult } from "@facilis.dev/ai";

import { applyPatch } from "@/facilis/apply-patch";

import { finding, type ChatWritesHost } from "./chat-write-types";
import { fileDiff } from "./diff";
import type { ChatTurnFileWrite, ChatTurnWrite } from "./write-types";

export interface PersistDeps {
  bridge: ChatWritesHost["bridge"];
  /** The kernel-bridge writer; tests inject their own. */
  apply: typeof applyPatch;
  /** The preview base URL for the framework revision refresh, when the host has one. */
  manifestBase(): string | null;
  /** Journal one call's record and extend the overlay with every patch it applied. */
  record(record: ChatTurnWrite, patches: readonly FilePatch[]): void;
}

export interface PreparedPatch {
  patch: FilePatch;
  /** The image this write replaces, preferring the turn overlay; null for a new file. */
  before: string | null;
}

export interface PersistSetResult {
  files: readonly ChatTurnFileWrite[];
  /** Rule 15's predicate for the set: it drops a table or a column. */
  destructive: boolean;
}

export type PersistSet =
  { ok: true; result: PersistSetResult } | { ok: false; errors: readonly ValidationError[] };

/** Join root + relative path without ever doubling a slash. */
function absolutePath(root: string, relative: string): string {
  return root.replace(/\/+$/, "") + "/" + relative.replace(/^\/+/, "");
}

/**
 * The image a write replaces: this turn's overlay first (an earlier call already changed the
 * file), then the project. Null for a new file — the journal's line counts are display-only, so
 * an unreadable file still gets its write.
 */
export async function beforeImage(
  host: ChatWritesHost,
  overlay: readonly FilePatch[],
  path: string,
): Promise<string | null> {
  const last = overlay.findLast((entry) => entry.path === path);
  if (last !== undefined) return last.action === "delete" ? null : (last.content ?? "");
  if (!host.files().includes(path)) return null;
  try {
    return await host.read(path);
  } catch {
    return null;
  }
}

/**
 * Put back what this call already wrote, from its own before-images: a created file is
 * removed, an updated or deleted one is restored to the bytes this call saw. The turn's
 * overlay is the source for a file written earlier in the turn, so an earlier write survives.
 */
async function rollback(
  deps: PersistDeps,
  root: string,
  prepared: readonly PreparedPatch[],
  written: readonly string[],
  deleted: readonly string[],
  signal: AbortSignal | undefined,
): Promise<void> {
  const byPath = new Map(prepared.map((entry) => [entry.patch.path, entry]));
  const options = signal === undefined ? undefined : { signal };
  for (const path of [...written, ...deleted]) {
    const entry = byPath.get(path);
    if (entry === undefined) continue;
    const abs = absolutePath(root, path);
    try {
      if (entry.before === null) {
        // oxlint-disable-next-line no-await-in-loop -- rollback replays the set in order.
        await deps.bridge.request("vv-rm", { path: abs, force: true }, options);
      } else {
        // oxlint-disable-next-line no-await-in-loop -- same: one deterministic VFS order.
        await deps.bridge.request("vv-write", { path: abs, contents: entry.before }, options);
      }
    } catch {
      // Best effort only: the caller already reports that the set did not land, and a failed
      // rollback must not turn a write failure into an exception the model cannot read.
    }
  }
}

/** The apply failures as per-path findings; the kernel reports them as "path: reason". */
function applyFindings(errors: readonly string[]): ValidationError[] {
  return errors.map((message) => {
    const separator = message.indexOf(": ");
    const path = separator > 0 ? message.slice(0, separator) : "";
    return finding(
      "apply-failed",
      path,
      message,
      "The file was not written; retry, or inspect the project before writing again.",
    );
  });
}

/**
 * Apply a validated set in ONE kernel call. A VFS failure rolls back the files this call
 * already wrote and returns findings, so nothing is journaled and the tree is unchanged.
 */
export async function persistPatches(
  deps: PersistDeps,
  prepared: readonly PreparedPatch[],
  validation: ValidationResult,
  context: PatchContext,
  root: string,
  signal: AbortSignal | undefined,
): Promise<PersistSet> {
  const manifestBase = deps.manifestBase();
  const applied = await deps.apply({
    bridge: deps.bridge,
    root,
    patches: prepared.map((entry) => entry.patch),
    context,
    requiresConfirmation: true,
    ...(manifestBase === null ? {} : { manifestBase }),
    ...(signal === undefined ? {} : { signal }),
  });
  if (!applied.ok) {
    await rollback(deps, root, prepared, applied.written, applied.deleted, signal);
    const errors = applyFindings([...applied.errors]);
    return {
      ok: false,
      errors: errors.length > 0 ? errors : applied.validation.errors,
    };
  }
  const files = prepared.map(({ patch, before }) => {
    const after = patch.action === "delete" ? null : (patch.content ?? "");
    const diff = fileDiff(before, after);
    return {
      path: patch.path,
      action: patch.action,
      added: diff.added,
      removed: diff.removed,
    } satisfies ChatTurnFileWrite;
  });
  const destructive = validation.destructive === true;
  deps.record(
    { files, destructive },
    prepared.map((entry) => entry.patch),
  );
  return { ok: true, result: { files, destructive } };
}
