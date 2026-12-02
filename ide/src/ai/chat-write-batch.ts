// write_files: several files as ONE atomic validated write (#263).
//
// A coherent change often spans files that only make sense together — a route plus its
// dbTables, the i18n key it uses, the component that calls it. The tool sends the whole set
// here and the engine treats it as ONE patch set: a single validator pass over the overlay plus
// the batch (so the files see each other), all-or-nothing application, one journal record and
// one clean-tree gate. Findings come back grouped per path; a pause holds the whole batch.

import type { FilePatch, SurfaceRequest, ValidationError } from "@facilis.dev/ai";

import {
  finding,
  MAX_WRITE_CHARS,
  type BatchWriteFile,
  type ChatWritesHost,
  type WriteFilesOutcome,
} from "./chat-write-types";
import { findingsJson } from "./ptc/protocol";
import {
  beforeImage,
  persistPatches,
  type PersistDeps,
  type PreparedPatch,
} from "./chat-write-persist";
import { validatePatchesWithHost } from "./patch-validation";
import { isSafeProjectPath } from "./ptc/policy";

/** One call carries a coherent change, not a project: the cap keeps a turn reviewable. */
export const MAX_BATCH_FILES = 25;

/** One entry of write_files: full content, or a deletion. */
export type BatchWriteRequest = { path: string; content: string } | { path: string; delete: true };

/** What the batch needs from the engine: its host, its journal and its turn state. */
export interface BatchWriteDeps {
  host: ChatWritesHost;
  persist: PersistDeps;
  signal: AbortSignal | undefined;
  /** Files written earlier this turn are the pre-patch project for the validator. */
  overlay(): readonly FilePatch[];
  /** The pause already open: nothing may land while a confirmation card waits. */
  pending(paths: readonly string[]): WriteFilesOutcome | null;
  /** The turn's clean-tree gate, cached by the engine: a refusal, or null when it may write. */
  gate(paths: readonly string[]): Promise<WriteFilesOutcome | null>;
  /** Hold the whole batch for the destructive-schema card (D-193). */
  pauseSchema(entries: readonly PreparedPatch[], changes: readonly string[]): WriteFilesOutcome;
  /** Hold the whole batch for the declaration card (D-226). */
  pauseSurface(
    entries: readonly PreparedPatch[],
    requests: readonly SurfaceRequest[],
  ): WriteFilesOutcome;
  /** The analyzer is unavailable: the turn ends instead of asking the model to repair. */
  markOutage(): void;
}

/** True when the path exists in the project or was already written this turn. */
function existsInTurn(deps: BatchWriteDeps, path: string): boolean {
  const written = deps.overlay().some((entry) => entry.path === path && entry.action !== "delete");
  return written || deps.host.files().includes(path);
}

/** The path/content checks that need no analyzer; a refused entry never reaches validation. */
function preflight(request: BatchWriteRequest): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!isSafeProjectPath(request.path)) {
    errors.push(
      finding(
        "file-path-allowed",
        request.path,
        "Write paths must be relative to the project root: " + JSON.stringify(request.path),
        "Use a project-relative path with no leading slash and no '..' or '.' segment.",
      ),
    );
  }
  if ("content" in request && request.content.length > MAX_WRITE_CHARS) {
    errors.push(
      finding(
        "file-content-cap",
        request.path,
        "The content is " +
          request.content.length +
          " characters; one write carries at most " +
          MAX_WRITE_CHARS +
          ".",
        "Split the file: write_files carries several files, not one huge one.",
      ),
    );
  }
  return errors;
}

interface GroupedFindings {
  files: readonly BatchWriteFile[];
  errors: ReturnType<typeof findingsJson>;
  warnings: ReturnType<typeof findingsJson>;
}

/**
 * Every batch path exactly once with the findings attributed to it. A finding about a path
 * outside the set (a cross-file rule naming the file that must change) stays at the top level
 * so it is not dropped.
 */
export function groupBatchFindings(
  paths: readonly string[],
  errors: readonly ValidationError[],
  warnings: readonly ValidationError[],
): GroupedFindings {
  const byPath = new Map<string, { errors: ValidationError[]; warnings: ValidationError[] }>(
    paths.map((path) => [path, { errors: [], warnings: [] }]),
  );
  const rest = { errors: [] as ValidationError[], warnings: [] as ValidationError[] };
  const bucket = (entry: ValidationError, severity: "errors" | "warnings") => {
    const target = byPath.get(entry.file);
    if (target === undefined) rest[severity].push(entry);
    else target[severity].push(entry);
  };
  for (const entry of errors) bucket(entry, "errors");
  for (const entry of warnings) bucket(entry, "warnings");
  return {
    files: paths.map((path) => {
      const own = byPath.get(path) ?? { errors: [], warnings: [] };
      return {
        path,
        ok: false,
        errors: findingsJson(own.errors),
        warnings: findingsJson(own.warnings),
      };
    }),
    errors: findingsJson(rest.errors),
    warnings: findingsJson(rest.warnings),
  };
}

/** Every path listed once as "not written", with the findings preflight produced. */
function refusedPreflight(
  requests: readonly BatchWriteRequest[],
  byPath: ReadonlyMap<string, readonly ValidationError[]>,
): WriteFilesOutcome {
  const files: BatchWriteFile[] = requests.map((request) => ({
    path: request.path,
    ok: false,
    errors: findingsJson(byPath.get(request.path) ?? []),
    warnings: [],
  }));
  return { ok: false, files, errors: [], warnings: [] };
}

/**
 * Validate the whole batch once and apply it as one unit: any finding, pause, outage or VFS
 * failure leaves the tree, the journal and the git checkpoint exactly as they were.
 */
export async function commitBatch(
  deps: BatchWriteDeps,
  requests: readonly BatchWriteRequest[],
): Promise<WriteFilesOutcome> {
  const paths = requests.map((request) => request.path);
  if (paths.length === 0) {
    return {
      ok: false,
      files: [],
      errors: findingsJson([
        finding(
          "write-batch-empty",
          "",
          "write_files needs at least one entry.",
          "Pass the files you are changing in the same call.",
        ),
      ]),
      warnings: [],
    };
  }
  const pending = deps.pending(paths);
  if (pending !== null) return pending;
  const gate = await deps.gate(paths);
  if (gate !== null) return gate;
  const root = deps.host.root();
  if (root === null) {
    const grouped = groupBatchFindings(
      paths,
      [
        finding(
          "project-root",
          "",
          "No project folder is open.",
          "Open a project, then retry the batch.",
        ),
      ],
      [],
    );
    return { ok: false, ...grouped };
  }
  const prepared: PreparedPatch[] = [];
  const refused = new Map<string, readonly ValidationError[]>();
  for (const request of requests) {
    const errors = preflight(request);
    if (errors.length > 0) {
      refused.set(request.path, errors);
      continue;
    }
    const deletion = "delete" in request;
    const action = deletion ? "delete" : existsInTurn(deps, request.path) ? "update" : "create";
    const patch: FilePatch = deletion
      ? { path: request.path, action: "delete" }
      : { path: request.path, action, content: request.content };
    // oxlint-disable-next-line no-await-in-loop -- one batch, its files resolved in order.
    prepared.push({ patch, before: await beforeImage(deps.host, deps.overlay(), request.path) });
  }
  if (refused.size > 0) return refusedPreflight(requests, refused);
  const checked = await validatePatchesWithHost(
    prepared.map((entry) => entry.patch),
    deps.host,
    {
      requiresConfirmation: true,
      overlay: deps.overlay(),
      ...(deps.signal === undefined ? {} : { signal: deps.signal }),
    },
  );
  const { validation } = checked;
  const infrastructure = [...validation.errors, ...validation.warnings].some(
    (entry) => entry.infrastructure === true,
  );
  if (checked.context === null || infrastructure) {
    deps.markOutage();
    return {
      ok: false,
      ...groupBatchFindings(paths, validation.errors, validation.warnings),
    };
  }
  if (!validation.ok) {
    return {
      ok: false,
      ...groupBatchFindings(paths, validation.errors, validation.warnings),
    };
  }
  if (validation.destructive === true) {
    return deps.pauseSchema(prepared, validation.destructiveChanges ?? []);
  }
  const surface = validation.surfaceRequests ?? [];
  if (surface.length > 0) return deps.pauseSurface(prepared, surface);
  const persisted = await persistPatches(
    deps.persist,
    prepared,
    validation,
    checked.context,
    root,
    deps.signal,
  );
  if (!persisted.ok) {
    return { ok: false, ...groupBatchFindings(paths, persisted.errors, []) };
  }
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
    destructive: persisted.result.destructive,
    files: persisted.result.files.map((file) => ({
      path: file.path,
      ok: true as const,
      action: file.action,
      bytes: bytes.get(file.path) ?? 0,
      added: file.added,
      removed: file.removed,
    })),
  };
}
