// The incremental write engine's shared shapes (D-181/D-193/D-226): what the engine needs
// from the chat host, the five outcomes a write can produce, and the finding constructors that
// the modules validating, applying and confirming a write all use.
//
// Split out of chat-writes.ts so that module, chat-write-persist.ts and chat-write-confirm.ts
// can share the types without importing each other's logic.

import type {
  Analysis,
  FilePatch,
  SurfaceRequest,
  SyntaxChecker,
  ValidationError,
} from "@facilis.dev/ai";

import type { PatchBridge } from "@/facilis/apply-patch";

import { findingsJson, type PtcJson } from "./ptc/protocol";
import type { ChatGitGateFailure, GitSafety } from "./types";
import type { BatchSchemaConfirmation } from "./write-types";

/** What the engine needs from the chat host; the analyzer and git seams belong to the host. */
export interface ChatWritesHost {
  root(): string | null;
  bridge: PatchBridge;
  manifestBase(): string | null;
  files(): readonly string[];
  read(path: string): Promise<string>;
  /** Rule 1's parser; the real host supplies it, tests may leave it out to fail closed. */
  syntaxChecker?(): SyntaxChecker | null;
  analyze(
    patches: readonly FilePatch[],
    signal?: AbortSignal,
    overlay?: readonly FilePatch[],
  ): Promise<{ before: Analysis; after: Analysis }>;
  safety: GitSafety;
}

/** A write that passed validation and reached the VFS. */
export interface WriteSuccess {
  ok: true;
  path: string;
  action: FilePatch["action"];
  /** UTF-8 bytes written; 0 for a delete. */
  bytes: number;
  /** The validated change drops a table or a column (rule 15's predicate). */
  destructive: boolean;
  added: number;
  removed: number;
}

/** The validator refused the write: the model reads these findings and repairs the call. */
export interface WriteFindings {
  ok: false;
  path: string;
  errors: PtcJson[];
  warnings: PtcJson[];
}

/** The clean-tree gate refused the write; the session pauses for the user's choice. */
export interface WriteGitRefusal {
  ok: false;
  path: string;
  git: ChatGitGateFailure;
}

/** The write drops a table or a column: the turn pauses until the user confirms (D-193). */
export interface WriteSchemaConfirmation {
  ok: false;
  path: string;
  /** Rule 15's own wording, e.g. `drops column "todos.title"`, and the files it would write. */
  confirmation: { changes: readonly string[]; paths: readonly string[] };
}

/**
 * The write adds one or more declared non-standard capabilities: the user must confirm every
 * declaration (D-226) before anything reaches the disk.
 */
export interface WriteSurfaceConfirmation {
  ok: false;
  path: string;
  /** The declaration sites, with the exact snippet and generated reason the card shows. */
  surface: { requests: readonly SurfaceRequest[] };
}

export type { BatchSchemaConfirmation } from "./write-types";

export type WriteOutcome =
  | WriteSuccess
  | WriteFindings
  | WriteGitRefusal
  | WriteSchemaConfirmation
  | WriteSurfaceConfirmation;

/**
 * The validator's answer for a write that was NOT applied (#262): the same findings write_file
 * would return, plus the two pauses a real write would hit before it lands.
 */
export interface WriteDryRun {
  ok: boolean;
  path: string;
  errors: PtcJson[];
  warnings: PtcJson[];
  /** Rule 15's predicate: the write drops a table or a column (D-193). */
  destructive: boolean;
  /** The write declares a non-standard capability, so it would pause for confirmation (D-226). */
  surface: boolean;
}
/** One tool call cannot stream an unbounded file into the validator. */
export const MAX_WRITE_CHARS = 200_000;

/** One file of a write_files batch: written, or refused with the findings for that path. */
export type BatchWriteFile =
  | {
      path: string;
      ok: true;
      action: FilePatch["action"];
      bytes: number;
      added: number;
      removed: number;
    }
  | { path: string; ok: false; errors: PtcJson[]; warnings: PtcJson[] };

/**
 * write_files' result (#263): ONE outcome for the whole set. On success every path is listed
 * once with its stats; on a refusal every path is listed once with its own findings (empty when
 * no finding names it) and nothing was written. A pause lists the paths it holds.
 */
export type WriteFilesOutcome =
  | { ok: true; files: readonly BatchWriteFile[]; destructive: boolean }
  | { ok: false; files: readonly BatchWriteFile[]; errors: PtcJson[]; warnings: PtcJson[] }
  | { ok: false; files: readonly string[]; git: ChatGitGateFailure }
  | { ok: false; files: readonly string[]; confirmation: BatchSchemaConfirmation }
  | { ok: false; files: readonly string[]; surface: { requests: readonly SurfaceRequest[] } };

export function finding(
  rule: string,
  path: string,
  message: string,
  fixHint: string,
): ValidationError {
  return { rule, severity: "error", file: path, message, fix_hint: fixHint };
}

export function findingsOutcome(
  path: string,
  errors: readonly ValidationError[],
  warnings: readonly ValidationError[] = [],
): WriteFindings {
  return { ok: false, path, errors: findingsJson(errors), warnings: findingsJson(warnings) };
}
