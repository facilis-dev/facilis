// A one-file tool call is a write_files batch of one (#263): this module maps the batch's
// outcome back to the single-file shape write_file/delete_file (and the confirmation path)
// have always returned, so the model sees one stable contract per tool.

import { findingsOutcome, type WriteFilesOutcome, type WriteOutcome } from "./chat-write-types";

/**
 * write_files' outcome as the one-file shape. Findings the batch could not attribute to its
 * path (a cross-file rule naming another file) stay on the result, so nothing is dropped.
 */
export function asSingleOutcome(outcome: WriteFilesOutcome, path: string): WriteOutcome {
  if ("git" in outcome) return { ok: false, path, git: outcome.git };
  if ("confirmation" in outcome) return { ok: false, path, confirmation: outcome.confirmation };
  if ("surface" in outcome) return { ok: false, path, surface: outcome.surface };
  const file = outcome.files[0];
  if (outcome.ok) {
    if (file === undefined || !file.ok) return findingsOutcome(path, []);
    return {
      ok: true,
      path,
      action: file.action,
      bytes: file.bytes,
      destructive: outcome.destructive,
      added: file.added,
      removed: file.removed,
    };
  }
  const errors =
    file !== undefined && !file.ok ? [...file.errors, ...outcome.errors] : outcome.errors;
  const warnings =
    file !== undefined && !file.ok ? [...file.warnings, ...outcome.warnings] : outcome.warnings;
  return { ok: false, path, errors, warnings };
}
