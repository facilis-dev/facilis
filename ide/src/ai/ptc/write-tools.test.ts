import { describe, expect, it, vi } from "vitest";

import type { ChatWrites, WriteDryRun, WriteOutcome } from "../chat-writes";
import type { PatchValidationHost } from "../patch-validation";
import { isPtcToolError, type PtcJson } from "./protocol";
import { createToolRouter } from "./tools";
import type { WriteToolHost } from "./write-tools";

function success(path: string, content: string): WriteOutcome {
  return {
    ok: true,
    path,
    action: "create",
    bytes: content.length,
    destructive: false,
    added: 1,
    removed: 0,
  };
}

function dryRun(path: string, overrides: Partial<WriteDryRun> = {}): WriteDryRun {
  return {
    ok: true,
    path,
    errors: [],
    warnings: [],
    destructive: false,
    surface: false,
    ...overrides,
  };
}

function fakeWrites(overrides: Partial<ChatWrites> = {}): ChatWrites {
  return {
    beginTurn: () => {},
    writeFile: async (path, content) => success(path, content),
    deleteFile: async (path) => ({
      ok: true,
      path,
      action: "delete",
      bytes: 0,
      destructive: false,
      added: 0,
      removed: 3,
    }),
    editFile: async (path, find, replace) => success(path, find + replace),
    validateWrite: async (path) => dryRun(path),
    writeFiles: async () => ({ ok: true, files: [], destructive: false }),
    turnWrites: () => [],
    takeGateFailure: () => null,
    takeSchemaConfirmation: () => null,
    applyPending: async () => ({ ok: false, path: "", errors: [], warnings: [] }),
    takeSurfaceConfirmation: () => null,
    applyPendingSurface: async () => ({ ok: false, path: "", errors: [], warnings: [] }),
    discardPendingSurface() {},
    outage: () => false,
    undoTurn: async () => ({ ok: true, errors: [] }),
    ...overrides,
  };
}

/** The router host: the write-tool tests never reach the analyzer (the engine is faked). */
function host(writes?: ChatWrites): PatchValidationHost & WriteToolHost {
  return {
    files: () => [],
    read: async () => "",
    manifestBase: () => null,
    analyze: async () => {
      throw new Error("the write tools do not analyze");
    },
    ...(writes === undefined ? {} : { writes }),
  };
}

async function call(name: string, args: unknown, writes?: ChatWrites): Promise<PtcJson> {
  return createToolRouter(host(writes)).execute({ name, args }, {});
}

async function refusal(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (isPtcToolError(error)) return error;
    throw error;
  }
  throw new Error("expected the tool call to be refused");
}

describe("write tool advertisement", () => {
  it("registers the write family only when the engine exists", () => {
    const withWrites = createToolRouter(host(fakeWrites()))
      .specs()
      .map((spec) => spec.name);
    const without = createToolRouter(host())
      .specs()
      .map((spec) => spec.name);
    for (const name of [
      "write_file",
      "delete_file",
      "edit_file",
      "validate_write",
      "write_files",
      "scaffold",
    ]) {
      expect(withWrites).toContain(name);
      expect(without).not.toContain(name);
    }
    expect(withWrites).toHaveLength(without.length + 6);
  });

  it("refuses a write call when the host has no engine", async () => {
    const error = await refusal(call("write_file", { path: "src/a.ts", content: "x" }));
    expect(error.message).toContain("not implemented");
  });
});

describe("write_file", () => {
  it("delegates to the engine and returns its outcome as data", async () => {
    const writeFile = vi.fn(async (path: string, content: string) => success(path, content));
    const result = await call(
      "write_file",
      { path: "src/a.ts", content: "export const a = 1;\n" },
      fakeWrites({ writeFile }),
    );
    expect(writeFile).toHaveBeenCalledWith("src/a.ts", "export const a = 1;\n");
    expect(result).toEqual(success("src/a.ts", "export const a = 1;\n"));
  });

  it("returns findings and git refusals as data instead of throwing", async () => {
    const findings: WriteOutcome = {
      ok: false,
      path: "src/a.ts",
      errors: [{ rule: "ts-parse", file: "src/a.ts", message: "bad", fix_hint: "fix it" }],
      warnings: [],
    };
    const result = await call(
      "write_file",
      { path: "src/a.ts", content: "bad" },
      fakeWrites({ writeFile: async () => findings }),
    );
    expect(result).toEqual(findings);

    const git: WriteOutcome = {
      ok: false,
      path: "src/a.ts",
      git: { code: "dirty-tree", changes: [{ path: "src/App.tsx", letter: "M" }] },
    };
    const refused = await call(
      "write_file",
      { path: "src/a.ts", content: "x" },
      fakeWrites({ writeFile: async () => git }),
    );
    expect(refused).toEqual(git);
  });

  it("refuses malformed arguments", async () => {
    expect((await refusal(call("write_file", null, fakeWrites()))).message).toContain(
      "JSON object",
    );
    expect((await refusal(call("write_file", { content: "x" }, fakeWrites()))).message).toContain(
      "path must be",
    );
    expect(
      (await refusal(call("write_file", { path: "", content: "x" }, fakeWrites()))).message,
    ).toContain("path must be");
    expect(
      (await refusal(call("write_file", { path: "src/a.ts" }, fakeWrites()))).message,
    ).toContain("content must be");
    expect(
      (await refusal(call("write_file", { path: "src/a.ts", content: 1 }, fakeWrites()))).message,
    ).toContain("content must be");
  });
});

describe("edit_file", () => {
  it("delegates path, find, replace and all to the engine", async () => {
    const editFile = vi.fn(async (path: string, find: string, replace: string) =>
      success(path, find + replace),
    );
    const result = await call(
      "edit_file",
      { path: "src/a.ts", find: "const a = 1;", replace: "const a = 2;", all: true },
      fakeWrites({ editFile }),
    );
    expect(editFile).toHaveBeenCalledWith("src/a.ts", "const a = 1;", "const a = 2;", true);
    expect(result).toEqual(success("src/a.ts", "const a = 1;const a = 2;"));

    // `all` is optional: an omitted flag is exactly-once, never replace-all.
    await call(
      "edit_file",
      { path: "src/a.ts", find: "a", replace: "b" },
      fakeWrites({ editFile }),
    );
    expect(editFile).toHaveBeenLastCalledWith("src/a.ts", "a", "b", false);
  });

  it("refuses malformed arguments", async () => {
    expect((await refusal(call("edit_file", null, fakeWrites()))).message).toContain("JSON object");
    expect(
      (await refusal(call("edit_file", { path: "src/a.ts", replace: "b" }, fakeWrites()))).message,
    ).toContain("find must be");
    expect(
      (await refusal(call("edit_file", { path: "src/a.ts", find: "", replace: "b" }, fakeWrites())))
        .message,
    ).toContain("find must be");
    expect(
      (await refusal(call("edit_file", { path: "src/a.ts", find: "a" }, fakeWrites()))).message,
    ).toContain("replace must be");
    expect(
      (
        await refusal(
          call(
            "edit_file",
            { path: "src/a.ts", find: "a", replace: "b", all: "yes" },
            fakeWrites(),
          ),
        )
      ).message,
    ).toContain("all must be a boolean");
  });

  it("returns a not-found refusal as data instead of throwing", async () => {
    const findings: WriteOutcome = {
      ok: false,
      path: "src/a.ts",
      errors: [
        { rule: "edit-find-not-found", file: "src/a.ts", message: "missing", fix_hint: "read it" },
      ],
      warnings: [],
    };
    const result = await call(
      "edit_file",
      { path: "src/a.ts", find: "nope", replace: "x" },
      fakeWrites({ editFile: async () => findings }),
    );
    expect(result).toEqual(findings);
  });
});

describe("write_files", () => {
  const batch = {
    ok: true as const,
    destructive: false,
    files: [
      {
        path: "src/a.ts",
        ok: true as const,
        action: "create" as const,
        bytes: 1,
        added: 1,
        removed: 0,
      },
      {
        path: "src/b.ts",
        ok: true as const,
        action: "delete" as const,
        bytes: 0,
        added: 0,
        removed: 2,
      },
    ],
  };

  it("delegates the whole batch to the engine and returns its outcome as data", async () => {
    const writeFiles = vi.fn(async () => batch);
    const result = await call(
      "write_files",
      {
        files: [
          { path: "src/a.ts", content: "x" },
          { path: "src/b.ts", delete: true },
        ],
      },
      fakeWrites({ writeFiles }),
    );
    expect(writeFiles).toHaveBeenCalledWith([
      { path: "src/a.ts", content: "x" },
      { path: "src/b.ts", delete: true },
    ]);
    expect(result).toEqual(batch);
  });

  it("refuses malformed batches before the engine sees them", async () => {
    const writes = fakeWrites();
    expect((await refusal(call("write_files", null, writes))).message).toContain("JSON object");
    expect((await refusal(call("write_files", {}, writes))).message).toContain("files must be");
    expect((await refusal(call("write_files", { files: [] }, writes))).message).toContain(
      "files must be",
    );
    const many = Array.from({ length: 26 }, (_, index) => ({
      path: "src/f" + index + ".ts",
      content: "x",
    }));
    expect((await refusal(call("write_files", { files: many }, writes))).message).toContain(
      "at most",
    );
    expect(
      (
        await refusal(
          call(
            "write_files",
            {
              files: [
                { path: "src/a.ts", content: "x" },
                { path: "src/a.ts", content: "y" },
              ],
            },
            writes,
          ),
        )
      ).message,
    ).toContain("more than once");
    expect(
      (
        await refusal(
          call(
            "write_files",
            { files: [{ path: "src/a.ts", content: "x", delete: true }] },
            writes,
          ),
        )
      ).message,
    ).toContain("cannot carry content and delete");
    expect(
      (await refusal(call("write_files", { files: [{ path: "src/a.ts" }] }, writes))).message,
    ).toContain("content must be a string");
    expect(
      (await refusal(call("write_files", { files: [{ path: 7, content: "x" }] }, writes))).message,
    ).toContain("must be a non-empty string");
  });
});

describe("validate_write", () => {
  it("delegates to the dry run and returns its answer as data", async () => {
    const validateWrite = vi.fn(async (path: string) =>
      dryRun(path, { ok: false, destructive: true, surface: true }),
    );
    const result = await call(
      "validate_write",
      { path: "db/schema.ts", content: "export const x = 1;\n" },
      fakeWrites({ validateWrite }),
    );
    expect(validateWrite).toHaveBeenCalledWith("db/schema.ts", "export const x = 1;\n");
    expect(result).toEqual({
      ok: false,
      path: "db/schema.ts",
      errors: [],
      warnings: [],
      destructive: true,
      surface: true,
    });
  });

  it("refuses malformed arguments", async () => {
    expect(
      (await refusal(call("validate_write", { path: "src/a.ts" }, fakeWrites()))).message,
    ).toContain("content must be");
    expect(
      (await refusal(call("validate_write", { content: "x" }, fakeWrites()))).message,
    ).toContain("path must be");
  });
});

describe("delete_file", () => {
  it("delegates to the engine and returns its outcome as data", async () => {
    const deleteFile = vi.fn(async (path: string) => ({
      ok: true as const,
      path,
      action: "delete" as const,
      bytes: 0,
      destructive: false,
      added: 0,
      removed: 3,
    }));
    const result = await call("delete_file", { path: "src/old.ts" }, fakeWrites({ deleteFile }));
    expect(deleteFile).toHaveBeenCalledWith("src/old.ts");
    expect(result).toEqual({
      ok: true,
      path: "src/old.ts",
      action: "delete",
      bytes: 0,
      destructive: false,
      added: 0,
      removed: 3,
    });
  });

  it("refuses malformed arguments and unknown fields are ignored", async () => {
    expect((await refusal(call("delete_file", [], fakeWrites()))).message).toContain("JSON object");
    expect((await refusal(call("delete_file", { path: 7 }, fakeWrites()))).message).toContain(
      "path must be",
    );
    const result = await call("delete_file", { path: "src/old.ts", extra: true }, fakeWrites());
    expect(result).toMatchObject({ ok: true, path: "src/old.ts" });
  });
});
