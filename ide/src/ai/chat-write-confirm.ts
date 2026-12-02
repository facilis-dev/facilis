// The confirmed half of a paused write (D-193/D-226): the user answered the card, so the write
// the turn paused on — one file, or the whole write_files batch — is validated again against
// the project as it is NOW (the card may have been open while the user edited), then applied
// as one unit. A destructive write is also recorded as the dev database's consent for exactly
// those drops; a surface confirmation passes confirmedSurface so the revalidation does not ask
// about the declarations again.

import type { FilePatch } from "@facilis.dev/ai";

import { groupBatchFindings } from "./chat-write-batch";
import { finding, type ChatWritesHost, type WriteFilesOutcome } from "./chat-write-types";
import { persistPatches, type PersistDeps, type PreparedPatch } from "./chat-write-persist";
import { validatePatchesWithHost } from "./patch-validation";
import { recordSchemaApprovals } from "./schema-approval";

export interface PendingWrite {
  /** The held write: one patch, or the whole batch the tool sent. */
  patches: readonly FilePatch[];
  /** Rule 15's wording: what the user confirmed. Absent for a surface confirmation. */
  changes?: readonly string[];
  /**
   * The user confirmed the batch's declared capabilities (D-226): the second validation must
   * not ask again, or the write would never land.
   */
  confirmedSurface?: boolean;
}

export interface ApplyConfirmedDeps {
  host: ChatWritesHost;
  /** The overlay as the turn left it when the card opened. */
  overlay(): readonly FilePatch[];
  /** The before-image a patch replaces, for the journal's line counts. */
  before(path: string): Promise<string | null>;
  persist: PersistDeps;
  /** The validator could not run: the turn ends as an outage, not a repair round. */
  markOutage(): void;
}

/** One refusal per held path: the whole batch stays unwritten. */
function refuse(paths: readonly string[], message: string, fixHint: string): WriteFilesOutcome {
  const errors = paths.map((path) => finding("surface-confirmation", path, message, fixHint));
  return { ok: false, ...groupBatchFindings(paths, errors, []) };
}

export async function applyConfirmedWrite(
  deps: ApplyConfirmedDeps,
  pending: PendingWrite,
): Promise<WriteFilesOutcome> {
  const paths = pending.patches.map((patch) => patch.path);
  const root = deps.host.root();
  if (root === null) {
    const errors = paths.map((path) =>
      finding("project-root", path, "No project folder is open.", "Open a project, then retry."),
    );
    return { ok: false, ...groupBatchFindings(paths, errors, []) };
  }
  const checked = await validatePatchesWithHost(pending.patches, deps.host, {
    requiresConfirmation: true,
    overlay: deps.overlay(),
    ...(pending.confirmedSurface === true ? { confirmedSurface: true } : {}),
  });
  if (checked.context === null) {
    deps.markOutage();
    return {
      ok: false,
      ...groupBatchFindings(paths, checked.validation.errors, checked.validation.warnings),
    };
  }
  if (!checked.validation.ok) {
    return {
      ok: false,
      ...groupBatchFindings(paths, checked.validation.errors, checked.validation.warnings),
    };
  }
  // A destructive write is confirmed by its own card; a declaration in the SAME batch is not
  // (D-226). Writing it would bypass the surface confirmation, so refuse and ask for a split:
  // the declaration's own call then pauses on the surface card.
  if (pending.confirmedSurface !== true && (checked.validation.surfaceRequests ?? []).length > 0) {
    return refuse(
      paths,
      "This write also declares a non-standard capability the user has not confirmed.",
      "Split the change: apply the schema change in its own call, then add the declaration.",
    );
  }
  const prepared: PreparedPatch[] = [];
  for (const patch of pending.patches) {
    // oxlint-disable-next-line no-await-in-loop -- one held write, its files restored in order.
    prepared.push({ patch, before: await deps.before(patch.path) });
  }
  const outcome = await persistPatches(
    deps.persist,
    prepared,
    checked.validation,
    checked.context,
    root,
    undefined,
  );
  if (!outcome.ok) return { ok: false, ...groupBatchFindings(paths, outcome.errors, []) };
  if (pending.changes !== undefined) await recordSchemaApprovals(deps.host, pending.changes);
  const bytes = new Map(
    prepared.map((entry) => [
      entry.patch.path,
      entry.patch.action === "delete"
        ? 0
        : new TextEncoder().encode(entry.patch.content ?? "").length,
    ]),
  );
  return {
    ok: true,
    destructive: outcome.result.destructive,
    files: outcome.result.files.map((file) => ({
      path: file.path,
      ok: true as const,
      action: file.action,
      bytes: bytes.get(file.path) ?? 0,
      added: file.added,
      removed: file.removed,
    })),
  };
}
