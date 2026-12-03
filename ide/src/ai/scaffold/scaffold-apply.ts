// The scaffold's write stage (issue #264): ONE validated patch set, then the turn's own engine.
//
// Split out of scaffold.ts so the two plans (route, page) stay readable: every scaffold ends
// here, and nothing in this module knows which kind it is writing.

import type { Analysis, FilePatch } from "@facilis.dev/ai";

import type { ChatWrites, WriteOutcome } from "../chat-writes";
import { validatePatchesWithHost, type PatchValidationHost } from "../patch-validation";
import { findingsJson, type PtcJson } from "../ptc/protocol";

import type { ScaffoldRefusal } from "./scaffold-types";

export interface ScaffoldDeps {
  /** The validator's own seam: files(), read(), analyze() and the write engine. */
  readonly host: PatchValidationHost & { readonly writes?: ChatWrites };
  /** The turn's cached analyzer facts (the same call get_schema answers from). */
  readonly analysis: () => Promise<Analysis>;
  readonly signal?: AbortSignal | undefined;
}

export interface ScaffoldFile {
  readonly path: string;
  readonly action: "create" | "update";
}

export interface ScaffoldApplied {
  readonly ok: true;
  readonly kind: "route" | "page";
  readonly files: readonly ScaffoldFile[];
  /** What the project now has that a read of the files alone would not state. */
  readonly notes: readonly string[];
  /** i18n keys the scaffold registered ([] for a route: the API answers in codes). */
  readonly keys: readonly string[];
  readonly warnings: readonly PtcJson[];
}

export interface ScaffoldRejected {
  readonly ok: false;
  readonly refused: string;
  readonly message: string;
  readonly errors?: readonly PtcJson[];
  readonly warnings?: readonly PtcJson[];
  /** Files already on disk when a later write of the same set was rejected. */
  readonly written?: readonly string[];
}

export type ScaffoldResult = ScaffoldApplied | ScaffoldRejected;

export function rejected(refusal: ScaffoldRefusal): ScaffoldRejected {
  return { ok: false, refused: refusal.refused, message: refusal.message };
}

export function patchOf(file: ScaffoldFile, content: string): FilePatch {
  return { path: file.path, action: file.action, content };
}

/** Validate the whole set, then write it in order; a rejection names what already landed. */
export async function apply(
  deps: ScaffoldDeps,
  patches: readonly FilePatch[],
  meta: {
    readonly kind: "route" | "page";
    readonly notes: readonly string[];
    readonly keys: readonly string[];
  },
): Promise<ScaffoldResult> {
  const writes = deps.host.writes;
  if (writes === undefined) {
    return {
      ok: false,
      refused: "no-writes",
      message: "the write engine is not available in this session.",
    };
  }
  const options = deps.signal === undefined ? {} : { signal: deps.signal };
  const checked = await validatePatchesWithHost(patches, deps.host, options);
  const validation = checked.validation;
  if (checked.context === null) {
    return {
      ok: false,
      refused: "validator-outage",
      message: "the project analyzer is unavailable, so nothing was written.",
      errors: findingsJson(validation.errors),
      warnings: findingsJson(validation.warnings),
    };
  }
  if (!validation.ok || validation.destructive) {
    return {
      ok: false,
      refused: validation.destructive ? "destructive" : "validation-failed",
      message: "the scaffolded set did not pass the validator, so nothing was written.",
      errors: findingsJson(validation.errors),
      warnings: findingsJson(validation.warnings),
    };
  }
  const files: ScaffoldFile[] = [];
  const written: string[] = [];
  for (const patch of patches) {
    if (patch.action === "delete") continue;
    // Sequential on purpose: each write validates against the project as the earlier ones
    // rewrote it (a page must exist before app.tsx may import it).
    // oxlint-disable-next-line no-await-in-loop
    const outcome: WriteOutcome = await writes.writeFile(
      patch.path,
      patch.content ?? "",
      deps.signal,
    );
    if (!outcome.ok) {
      return {
        ok: false,
        refused: "write-rejected",
        message: "the write path refused " + patch.path + ", so nothing further was written.",
        errors: "errors" in outcome ? outcome.errors : [],
        written,
      };
    }
    files.push({ path: patch.path, action: patch.action });
    written.push(patch.path);
  }
  return {
    ok: true,
    kind: meta.kind,
    files,
    notes: meta.notes,
    keys: meta.keys,
    warnings: findingsJson(validation.warnings),
  };
}
