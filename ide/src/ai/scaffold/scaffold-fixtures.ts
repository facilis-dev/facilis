// A small, real project for the scaffold tests (issue #264).
//
// The scaffold's contract is "the generated file passes the 24-rule validator", so the tests
// cannot use a stub: this fixture carries the todo app's shape (RLS-scoped table, declared
// permissions, page primitives, a NavLink layout) and the write engine re-validates every
// write exactly like the chat's engine. Test-only — nothing in the app imports this module.

import type { Analysis, FilePatch } from "@facilis.dev/ai";

import { analyzeHostFiles } from "../analysis-fixtures";
import { groupBatchFindings } from "../chat-write-batch";
import { finding, findingsOutcome } from "../chat-write-types";
import type {
  BatchWriteFile,
  ChatWrites,
  WriteDryRun,
  WriteFilesOutcome,
  WriteOutcome,
} from "../chat-writes";
import { countOccurrences, replaceAll, replaceOnce } from "../find-replace";
import { findingsJson } from "../ptc/protocol";
import { validatePatchesWithHost, type PatchValidationHost } from "../patch-validation";

import { SCAFFOLD_SOURCES } from "./scaffold-fixture-project";

export interface ScaffoldFixture {
  readonly host: PatchValidationHost & { readonly writes: ChatWrites };
  /** The live project: the write engine mutates it as the scaffold writes. */
  readonly sources: Map<string, string>;
  read(path: string): string;
  /** The turn's cached analyzer facts, as the PTC router would supply them. */
  facts(): Promise<Analysis>;
}

/** A project whose write engine validates and applies, i.e. the real path minus git. */
export function scaffoldFixture(overrides: Readonly<Record<string, string>> = {}): ScaffoldFixture {
  const sources = new Map(Object.entries({ ...SCAFFOLD_SOURCES, ...overrides }));
  const read = (path: string): string => sources.get(path) ?? "";
  const analyze = (
    patches: readonly FilePatch[],
    _signal?: AbortSignal,
    overlay?: readonly FilePatch[],
  ) =>
    analyzeHostFiles([...sources.keys()], async (path) => read(path), [
      ...(overlay ?? []),
      ...patches,
    ]);
  const host: PatchValidationHost = {
    files: () => [...sources.keys()],
    read: async (path) => read(path),
    manifestBase: () => null,
    // Rule 1's parser: the tests have no editor service, so a clean check is the honest stub.
    syntaxChecker: () => ({ check: async () => [] }),
    analyze,
  };
  const writes: ChatWrites = {
    beginTurn() {},
    turnWrites: () => [],
    takeGateFailure: () => null,
    takeSchemaConfirmation: () => null,
    takeSurfaceConfirmation: () => null,
    discardPendingSurface() {},
    outage: () => false,
    undoTurn: async () => ({ ok: true, errors: [] }),
    applyPending: async () => ({ ok: false, path: "", errors: [], warnings: [] }),
    applyPendingSurface: async () => ({ ok: false, path: "", errors: [], warnings: [] }),
    // The scaffold writes whole files; the edit and dry-run tools land here as the turn's engine
    // exposes them (#262), with the same exact-match contract so a later test can rely on them.
    async editFile(path, find, replace, all = false): Promise<WriteOutcome> {
      const current = sources.has(path) ? read(path) : "";
      const count = countOccurrences(current, find);
      if (count === 0 || (count > 1 && !all)) {
        return findingsOutcome(path, [
          finding("edit-find", path, "find must match once.", "Extend find or pass all: true."),
        ]);
      }
      const next =
        count > 1 ? replaceAll(current, find, replace) : replaceOnce(current, find, replace);
      return writes.writeFile(path, next);
    },
    async validateWrite(path, content, signal): Promise<WriteDryRun> {
      const patch: FilePatch = { path, content, action: sources.has(path) ? "update" : "create" };
      const checked = await validatePatchesWithHost([patch], host, {
        requiresConfirmation: true,
        ...(signal === undefined ? {} : { signal }),
      });
      const { validation } = checked;
      return {
        ok: validation.ok,
        path,
        errors: findingsJson(validation.errors),
        warnings: findingsJson(validation.warnings),
        destructive: validation.destructive === true,
        surface: (validation.surfaceRequests ?? []).length > 0,
      };
    },
    async writeFile(path, content): Promise<WriteOutcome> {
      const action = sources.has(path) ? "update" : "create";
      const checked = await validatePatchesWithHost([{ path, action, content }], host);
      if (!checked.validation.ok) {
        return {
          ok: false,
          path,
          errors: findingsJson(checked.validation.errors),
          warnings: findingsJson(checked.validation.warnings),
        };
      }
      sources.set(path, content);
      return {
        ok: true,
        path,
        action,
        bytes: content.length,
        destructive: false,
        added: 1,
        removed: 0,
      };
    },
    async deleteFile(path): Promise<WriteOutcome> {
      sources.delete(path);
      return {
        ok: true,
        path,
        action: "delete",
        bytes: 0,
        destructive: false,
        added: 0,
        removed: 1,
      };
    },
    // write_files (#263): one validator pass over the set, then all-or-nothing application.
    async writeFiles(files, signal): Promise<WriteFilesOutcome> {
      const patches: FilePatch[] = files.map((file) =>
        "delete" in file
          ? { path: file.path, action: "delete" }
          : {
              path: file.path,
              action: sources.has(file.path) ? "update" : "create",
              content: file.content,
            },
      );
      const checked = await validatePatchesWithHost(patches, host, {
        requiresConfirmation: true,
        ...(signal === undefined ? {} : { signal }),
      });
      const { validation } = checked;
      if (!validation.ok) {
        return {
          ok: false,
          ...groupBatchFindings(
            files.map((file) => file.path),
            validation.errors,
            validation.warnings,
          ),
        };
      }
      const written: BatchWriteFile[] = patches.map((patch) => {
        if (patch.action === "delete") sources.delete(patch.path);
        else sources.set(patch.path, patch.content ?? "");
        return {
          path: patch.path,
          ok: true,
          action: patch.action,
          bytes: patch.content?.length ?? 0,
          added: patch.action === "delete" ? 0 : 1,
          removed: patch.action === "delete" ? 1 : 0,
        };
      });
      return { ok: true, files: written, destructive: validation.destructive === true };
    },
  };
  return {
    host: { ...host, writes },
    sources,
    read,
    facts: async () => (await analyze([])).after,
  };
}
