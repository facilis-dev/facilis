// The turn's write state (D-181/D-193/D-226, #262/#263): the clean-tree gate, the write the
// turn paused on for a confirmation, and the validator outage flag.
//
// chat-writes.ts owns the write paths and the journal; what the turn must REMEMBER between
// calls lives here, so every path (write_file/delete_file, the write_files batch, edit_file)
// shares ONE gate and ONE pending card: a second call may never land while a card is open.
// Split out of chat-writes.ts to keep that module under the 300-line limit.

import type { FilePatch, SurfaceRequest } from "@facilis.dev/ai";

import type {
  BatchSchemaConfirmation,
  ChatWritesHost,
  WriteFilesOutcome,
} from "./chat-write-types";
import type { ChatGitGateFailure } from "./types";

/** The destructive write (rule 15) the turn paused on, as the engine holds it. */
export interface PendingConfirm {
  patches: readonly FilePatch[];
  changes: readonly string[];
}

/** The declaration write (D-226) the turn paused on; same lifecycle as PendingConfirm. */
export interface PendingSurface {
  patches: readonly FilePatch[];
  requests: readonly SurfaceRequest[];
}

export interface WriteTurnState {
  /** Reset the gate cache, both pending cards and the outage flag (the journal stays the engine's). */
  beginTurn(): void;
  /** A confirmation is open: the batch must not land first (the turn is paused). */
  pendingRefusal(paths: readonly string[]): WriteFilesOutcome | null;
  /** Rule 15's card, holding the WHOLE batch: nothing from it may land before the answer. */
  pauseSchema(
    entries: readonly { patch: FilePatch }[],
    changes: readonly string[],
  ): WriteFilesOutcome;
  /** The declaration card (D-226), holding the whole batch for the same reason. */
  pauseSurface(
    entries: readonly { patch: FilePatch }[],
    requests: readonly SurfaceRequest[],
  ): WriteFilesOutcome;
  /** The first write of the turn needs HEAD plus a clean tree: that checkpoint is consent. */
  gate(paths: readonly string[]): Promise<WriteFilesOutcome | null>;
  markOutage(): void;
  outage(): boolean;
  /** The pending gate failure, returned once (the turn loop pauses on it). */
  takeGate(): ChatGitGateFailure | null;
  /** The destructive write waiting for the answer, taken (applyPending owns it now). */
  takeConfirm(): PendingConfirm | null;
  /** A peek, not a take: the pause decision (apply or discard) still needs the patches. */
  peekSurface(): PendingSurface | null;
  /** The user answered the declaration card: forget it before the revalidation runs. */
  takeSurface(): PendingSurface | null;
  discardSurface(): void;
  /** The card itself: rule 15's wording plus every path the held write would land. */
  schemaCard(): BatchSchemaConfirmation | null;
}

export function createWriteTurnState(host: ChatWritesHost): WriteTurnState {
  // Cached only after it PASSED: a refused gate is re-checked on retry, once the user has
  // committed and the tree is clean again ("commit and continue").
  let gated = false;
  let gateFailure: ChatGitGateFailure | null = null;
  let validatorOutage = false;
  let pendingConfirm: PendingConfirm | null = null;
  let pendingSurface: PendingSurface | null = null;

  function beginTurn(): void {
    gated = false;
    gateFailure = null;
    validatorOutage = false;
    pendingConfirm = null;
    pendingSurface = null;
  }

  function pendingRefusal(paths: readonly string[]): WriteFilesOutcome | null {
    if (pendingConfirm !== null) {
      return {
        ok: false,
        files: paths,
        confirmation: {
          changes: pendingConfirm.changes,
          paths: pendingConfirm.patches.map((patch) => patch.path),
        },
      };
    }
    if (pendingSurface !== null) {
      return { ok: false, files: paths, surface: { requests: pendingSurface.requests } };
    }
    return null;
  }

  function pauseSchema(
    entries: readonly { patch: FilePatch }[],
    changes: readonly string[],
  ): WriteFilesOutcome {
    const patches = entries.map((entry) => entry.patch);
    const paths = patches.map((patch) => patch.path);
    pendingConfirm = { patches, changes };
    return { ok: false, files: paths, confirmation: { changes, paths } };
  }

  function pauseSurface(
    entries: readonly { patch: FilePatch }[],
    requests: readonly SurfaceRequest[],
  ): WriteFilesOutcome {
    const patches = entries.map((entry) => entry.patch);
    pendingSurface = { patches, requests };
    return { ok: false, files: patches.map((patch) => patch.path), surface: { requests } };
  }

  async function gate(paths: readonly string[]): Promise<WriteFilesOutcome | null> {
    if (gated) return null;
    const result = await host.safety.gate();
    if (!result.ok) {
      gateFailure = result.failure;
      return { ok: false, files: paths, git: result.failure };
    }
    gated = true;
    return null;
  }

  return {
    beginTurn,
    pendingRefusal,
    pauseSchema,
    pauseSurface,
    gate,
    markOutage() {
      validatorOutage = true;
    },
    outage: () => validatorOutage,
    takeGate() {
      const failure = gateFailure;
      gateFailure = null;
      return failure;
    },
    takeConfirm() {
      const pending = pendingConfirm;
      pendingConfirm = null;
      return pending;
    },
    peekSurface: () => pendingSurface,
    takeSurface() {
      const pending = pendingSurface;
      pendingSurface = null;
      return pending;
    },
    discardSurface() {
      pendingSurface = null;
    },
    schemaCard() {
      return pendingConfirm === null
        ? null
        : { changes: pendingConfirm.changes, paths: pendingConfirm.patches.map((p) => p.path) };
    },
  };
}
