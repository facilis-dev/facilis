// The AI's surgical edit and validator dry run (#262).
//
// An accepted edit is not a second write path: the merged file goes through the same commit the
// engine uses for write_file (validator, clean-tree gate, journal, the D-193/D-226 confirmation
// cards), so Undo and consent are unchanged. A dry run calls the same validator with the turn's
// overlay and stops there — nothing is written, journaled or gated — so the model can prove a
// risky write before committing to it.
//
// The engine owns the turn state (overlay, gate, pending confirmations), so this module receives
// that state as a seam rather than importing it: chat-writes.ts stays the single writer.

import type { FilePatch } from "@facilis.dev/ai";

import { guardWrite } from "./chat-write-guards";
import {
  finding,
  findingsOutcome,
  type ChatWritesHost,
  type WriteDryRun,
  type WriteFindings,
  type WriteOutcome,
} from "./chat-write-types";
import {
  candidateLines,
  countOccurrences,
  lineCount,
  replaceAll,
  replaceOnce,
} from "./find-replace";
import { validatePatchesWithHost } from "./patch-validation";
import { findingsJson } from "./ptc/protocol";

/** The turn state the edit and dry-run tools need from the engine. */
export interface EditDeps {
  host: ChatWritesHost;
  /** Writes already applied this turn: the pre-patch project (D-181). */
  overlay(): readonly FilePatch[];
  /** True when the path exists on disk or in this turn's overlay. */
  exists(path: string): boolean;
  /** The content as the turn sees it (overlay first); null when the file is absent or unreadable. */
  current(path: string): Promise<string | null>;
  /** The engine's one write path: gate, validation, journal, confirmations. */
  commit(
    path: string,
    action: FilePatch["action"],
    content: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<WriteOutcome>;
}

function missingFile(path: string): WriteFindings {
  return findingsOutcome(path, [
    finding(
      "edit-file-missing",
      path,
      "The file does not exist in the project: " + JSON.stringify(path),
      "Create it with write_file, then edit the file you wrote.",
    ),
  ]);
}

function unreadableFile(path: string): WriteFindings {
  return findingsOutcome(path, [
    finding(
      "edit-file-unreadable",
      path,
      "The file exists but its content could not be read, so an exact edit cannot be anchored.",
      "Use write_file for this file instead of edit_file.",
    ),
  ]);
}

function notFound(path: string, content: string, find: string): WriteFindings {
  const candidates = candidateLines(content, find);
  const where =
    candidates.length === 0
      ? "no line in the file resembles the fragment"
      : "closest lines: " +
        candidates.map((line) => line.line + ": " + JSON.stringify(line.text)).join(", ");
  return findingsOutcome(path, [
    finding(
      "edit-find-not-found",
      path,
      "find does not occur in " + path + " (" + lineCount(content) + " lines); " + where + ".",
      "Read the file and copy the exact text into find, or pass the whole new content to write_file.",
    ),
  ]);
}

function ambiguousMatch(path: string, count: number): WriteFindings {
  return findingsOutcome(path, [
    finding(
      "edit-find-ambiguous",
      path,
      "find occurs " + count + " times in " + path + "; an edit must match exactly once.",
      "Extend find with the surrounding lines until it matches once, or pass all: true to replace every occurrence.",
    ),
  ]);
}

/** Replace an exact fragment (exactly once, or every occurrence with `all`). */
export async function editFileIn(
  deps: EditDeps,
  path: string,
  find: string,
  replace: string,
  all: boolean,
  signal?: AbortSignal,
): Promise<WriteOutcome> {
  const guard = guardWrite(path, undefined);
  if (guard !== null) return guard;
  const current = await deps.current(path);
  if (current === null) return deps.exists(path) ? unreadableFile(path) : missingFile(path);
  const count = countOccurrences(current, find);
  if (count === 0) return notFound(path, current, find);
  if (count > 1 && !all) return ambiguousMatch(path, count);
  const content =
    count > 1 ? replaceAll(current, find, replace) : replaceOnce(current, find, replace);
  return deps.commit(path, "update", content, signal);
}

/** The validator's answer for a would-be write, without writing, journaling or gating. */
export async function validateWriteIn(
  deps: EditDeps,
  path: string,
  content: string,
  signal?: AbortSignal,
): Promise<WriteDryRun> {
  const guard = guardWrite(path, content);
  if (guard !== null) return { ...guard, destructive: false, surface: false };
  if (deps.host.root() === null) {
    const missingRoot = findingsOutcome(path, [
      finding("project-root", path, "No project folder is open.", "Open a project, then retry."),
    ]);
    return { ...missingRoot, destructive: false, surface: false };
  }
  const patch: FilePatch = { path, action: deps.exists(path) ? "update" : "create", content };
  const checked = await validatePatchesWithHost([patch], deps.host, {
    requiresConfirmation: true,
    overlay: deps.overlay(),
    ...(signal === undefined ? {} : { signal }),
  });
  return {
    ok: checked.validation.ok,
    path,
    errors: findingsJson(checked.validation.errors),
    warnings: findingsJson(checked.validation.warnings),
    destructive: checked.validation.destructive === true,
    surface: (checked.validation.surfaceRequests ?? []).length > 0,
  };
}
