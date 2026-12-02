// write_files: several files as ONE atomic write (#263).
//
// The batch is validated as a single patch set (the files see each other), applied
// all-or-nothing, and journaled as one record. These scenarios are the issue's acceptance
// criteria: one validator pass, a fault that leaves everything untouched, a destructive entry
// that holds the whole batch, per-path findings, mixed writes and deletes, and Undo as one
// action.

import { describe, expect, it } from "vitest";

import type { FilePatch, SyntaxChecker } from "@facilis.dev/ai";
import type { ApplyPatchInput, ApplyPatchResult } from "@/facilis/apply-patch";
import { overlayPatches } from "@/facilis/patch-analysis";
import { analyzeSources } from "./analysis-fixtures";
import {
  createChatWrites,
  MAX_WRITE_CHARS,
  type BatchWriteFile,
  type ChatWrites,
  type ChatWritesHost,
  type WriteFilesOutcome,
} from "./chat-writes";
import type { GitGate, GitSafety } from "./types";

const APP_PATH = "src/App.tsx";
const APP = "export const App = () => null;\n";
const CHECKED: SyntaxChecker = { check: async () => [] };
const CLEAN_GATE: GitGate = { ok: true, head: "0123456789abcdef" };

/** A helper, its schema, its locales key and the pages that call it: one coherent change. */
const BATCH = [
  { path: "src/lib/todos.ts", content: "export const todos: string[] = [];\n" },
  { path: "db/schema.ts", content: "export {};\n" },
  { path: "locales/en.json", content: "{}\n" },
  { path: "src/components/todo-list.tsx", content: "export const TodoList = () => null;\n" },
  { path: "src/pages/todos.tsx", content: "export const Todos = () => null;\n" },
];

const SCHEMA = `import { pgTable, text, uuid } from "drizzle-orm/pg-core";

// system-only: fixture table, reached only through the audited system identity (D-211)
export const todos = pgTable("todos", {
  id: uuid("id").primaryKey(),
  title: text("title").notNull(),
});
`;
const PACKAGE = JSON.stringify({ dependencies: { "drizzle-orm": "^0.44.0" } }, null, 2) + "\n";

interface BridgeCall {
  type: string;
  extra: Record<string, unknown>;
}

interface Harness {
  writes: ChatWrites;
  analyzes: { patches: readonly FilePatch[]; overlay: readonly FilePatch[] }[];
  applyCalls: ApplyPatchInput[];
  bridgeCalls: BridgeCall[];
  restores: string[][];
  gateCalls(): number;
}

interface HarnessOptions {
  sources?: Map<string, string>;
  apply?: (input: ApplyPatchInput) => Promise<ApplyPatchResult>;
  syntaxChecker?: SyntaxChecker;
  gate?: GitGate;
}

/** The kernel-bridge writer's success shape: the fake apply never re-validates. */
function defaultApply(input: ApplyPatchInput): Promise<ApplyPatchResult> {
  const written = input.patches.filter((patch) => patch.action !== "delete").map((p) => p.path);
  const deleted = input.patches.filter((patch) => patch.action === "delete").map((p) => p.path);
  return Promise.resolve({
    ok: true,
    validation: { ok: true, errors: [], warnings: [] },
    written,
    deleted,
    revision: null,
    errors: [],
  });
}

function harness(options: HarnessOptions = {}): Harness {
  const sources = options.sources ?? new Map([[APP_PATH, APP]]);
  const analyzes: Harness["analyzes"] = [];
  const applyCalls: ApplyPatchInput[] = [];
  const bridgeCalls: BridgeCall[] = [];
  const restores: string[][] = [];
  let gateCalls = 0;
  const safety: GitSafety = {
    async gate() {
      gateCalls += 1;
      return options.gate ?? CLEAN_GATE;
    },
    async commitAll() {
      return { ok: true };
    },
    async init() {
      return { ok: true };
    },
    async restore(paths) {
      restores.push([...paths]);
      return { ok: true, errors: [] };
    },
  };
  const host: ChatWritesHost = {
    root: () => "/projects/app",
    bridge: {
      request: async (type, extra) => {
        bridgeCalls.push({ type, extra: (extra ?? {}) as Record<string, unknown> });
        return { ok: true };
      },
    },
    manifestBase: () => null,
    files: () => [...sources.keys()],
    read: async (path) => sources.get(path) ?? "",
    syntaxChecker: () => options.syntaxChecker ?? CHECKED,
    async analyze(patches, _signal, overlay = []) {
      analyzes.push({ patches: [...patches], overlay: [...overlay] });
      const base = overlayPatches(sources, overlay);
      return { before: analyzeSources(base), after: analyzeSources(overlayPatches(base, patches)) };
    },
    safety,
  };
  const writes = createChatWrites(host, {
    apply: async (input) => {
      applyCalls.push(input);
      return (options.apply ?? defaultApply)(input);
    },
  });
  return { writes, analyzes, applyCalls, bridgeCalls, restores, gateCalls: () => gateCalls };
}

/** The per-file results, or null when the batch was refused before the files were judged. */
function filesOf(outcome: WriteFilesOutcome): readonly BatchWriteFile[] | null {
  if (outcome.ok) return outcome.files;
  if ("git" in outcome || "confirmation" in outcome || "surface" in outcome) return null;
  return outcome.files;
}

/** The findings of one path of a refused batch. */
function findingsOf(outcome: WriteFilesOutcome, path: string) {
  return (filesOf(outcome) ?? []).flatMap((file) =>
    file.path === path && !file.ok ? file.errors : [],
  );
}

describe("write_files atomic batch", () => {
  it("validates the set once and journals it as one record", async () => {
    const h = harness();
    const outcome = await h.writes.writeFiles(BATCH);
    expect(outcome.ok).toBe(true);
    // One validator pass over the WHOLE set: the files see each other.
    expect(h.analyzes).toHaveLength(1);
    expect(h.analyzes[0]?.patches.map((patch) => patch.path)).toEqual(BATCH.map((f) => f.path));
    expect(h.analyzes[0]?.overlay).toEqual([]);
    // One gate, one kernel apply, one journal entry.
    expect(h.gateCalls()).toBe(1);
    expect(h.applyCalls).toHaveLength(1);
    expect(h.applyCalls[0]?.patches).toHaveLength(BATCH.length);
    expect(h.writes.turnWrites()).toHaveLength(1);
    expect(h.writes.turnWrites()[0]?.files.map((file) => file.path)).toEqual(
      BATCH.map((f) => f.path),
    );
    expect(h.writes.turnWrites()[0]?.destructive).toBe(false);
    // The result lists every path once, with its stats.
    expect((filesOf(outcome) ?? []).map((file) => [file.path, file.ok])).toEqual(
      BATCH.map((f) => [f.path, true]),
    );
  });

  it("keeps the tree, the journal and the checkpoint untouched when one file has a fault", async () => {
    const fault = "src/components/todo-list.tsx";
    const h = harness({
      syntaxChecker: {
        check: async (path) =>
          path === fault ? [{ line: 1, column: 1, message: "Unexpected token" }] : [],
      },
    });
    const outcome = await h.writes.writeFiles(BATCH);
    expect(outcome.ok).toBe(false);
    // The finding names the path and the rule; every path is still listed once.
    expect(findingsOf(outcome, fault)).toContainEqual(
      expect.objectContaining({ rule: "ts-parse", file: fault }),
    );
    expect((filesOf(outcome) ?? []).map((file) => file.path)).toEqual(BATCH.map((f) => f.path));
    expect(findingsOf(outcome, BATCH[0]!.path)).toEqual([]);
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.turnWrites()).toHaveLength(0);
    expect(h.bridgeCalls).toHaveLength(0);
    expect(h.writes.takeGateFailure()).toBeNull();
  });

  it("rolls back a partial kernel apply", async () => {
    const failed = BATCH[2]!.path;
    const h = harness({
      apply: async (input) => ({
        ok: false,
        validation: { ok: true, errors: [], warnings: [] },
        written: [input.patches[0]!.path],
        deleted: [],
        revision: null,
        errors: [failed + ": kernel refused"],
      }),
    });
    const outcome = await h.writes.writeFiles(BATCH);
    expect(outcome.ok).toBe(false);
    expect(findingsOf(outcome, failed)).toContainEqual(
      expect.objectContaining({ rule: "apply-failed", file: failed }),
    );
    expect(h.writes.turnWrites()).toHaveLength(0);
    // All-or-nothing: the file the kernel already wrote is put back from this call's image.
    expect(h.bridgeCalls).toContainEqual({
      type: "vv-rm",
      extra: { path: "/projects/app/" + BATCH[0]!.path, force: true },
    });
  });

  it("refuses a file over the cap per path without validating", async () => {
    const huge = { path: "src/huge.ts", content: "x".repeat(MAX_WRITE_CHARS + 1) };
    const h = harness();
    const outcome = await h.writes.writeFiles([
      huge,
      { path: "src/ok.ts", content: "export {};\n" },
    ]);
    expect(outcome.ok).toBe(false);
    expect(findingsOf(outcome, huge.path)).toContainEqual(
      expect.objectContaining({ rule: "file-content-cap", file: huge.path }),
    );
    expect(h.analyzes).toHaveLength(0);
    expect(h.applyCalls).toHaveLength(0);
  });
});

describe("write_files destructive and mixed batches", () => {
  function schemaHarness(options: HarnessOptions = {}): Harness {
    return harness({
      ...options,
      sources:
        options.sources ??
        new Map([
          ["db/schema.ts", SCHEMA],
          ["package.json", PACKAGE],
        ]),
    });
  }

  const drop = { path: "db/schema.ts", content: "export {};\n" };
  const others = [
    { path: "src/components/todos.tsx", content: "export const Todos = () => null;\n" },
    { path: "src/pages/todos.tsx", content: "export const TodosPage = () => null;\n" },
  ];

  it("holds the WHOLE batch for the destructive confirmation and applies it all on confirm", async () => {
    const h = schemaHarness();
    const outcome = await h.writes.writeFiles([drop, ...others]);
    expect(outcome.ok).toBe(false);
    if (outcome.ok || !("confirmation" in outcome)) throw new Error("expected a pause");
    expect(outcome.confirmation.changes).toContain('drops table "todos"');
    expect(outcome.confirmation.paths).toEqual([drop.path, ...others.map((f) => f.path)]);
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.turnWrites()).toHaveLength(0);
    expect(h.writes.takeSchemaConfirmation()).toEqual({
      changes: expect.arrayContaining(['drops table "todos"']),
      paths: [drop.path, ...others.map((f) => f.path)],
    });

    const applied = await h.writes.applyPending();
    expect(applied.ok).toBe(true);
    expect(h.applyCalls).toHaveLength(1);
    expect(h.applyCalls[0]?.patches.map((patch) => patch.path)).toEqual([
      drop.path,
      ...others.map((f) => f.path),
    ]);
    expect(h.writes.turnWrites()).toHaveLength(1);
  });

  it("writes nothing while the confirmation is open, and nothing if it is never applied", async () => {
    const h = schemaHarness();
    await h.writes.writeFiles([drop, ...others]);
    const blocked = await h.writes.writeFiles([
      { path: "src/late.ts", content: "export const late = 1;\n" },
    ]);
    expect(blocked.ok).toBe(false);
    expect(blocked.ok || !("confirmation" in blocked) || blocked.confirmation.paths).toContain(
      drop.path,
    );
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.turnWrites()).toHaveLength(0);
  });

  it("mixes deletes with writes and matches delete_file for a delete-only batch", async () => {
    const h = harness();
    const mixed = await h.writes.writeFiles([
      { path: APP_PATH, delete: true },
      { path: "src/new.ts", content: "export const value = 1;\n" },
    ]);
    expect(mixed.ok).toBe(true);
    expect((filesOf(mixed) ?? []).map((file) => [file.path, file.ok && file.action])).toEqual([
      [APP_PATH, "delete"],
      ["src/new.ts", "create"],
    ]);
    expect(h.writes.turnWrites()[0]?.files.map((file) => file.action)).toEqual([
      "delete",
      "create",
    ]);

    const only = harness();
    const removed = await only.writes.writeFiles([{ path: APP_PATH, delete: true }]);
    expect(removed.ok).toBe(true);
    expect((filesOf(removed) ?? [])[0]).toMatchObject({
      path: APP_PATH,
      ok: true,
      action: "delete",
      bytes: 0,
    });
    expect(only.writes.turnWrites()).toEqual([
      { files: [{ path: APP_PATH, action: "delete", added: 0, removed: 1 }], destructive: false },
    ]);
  });

  it("undoes the batch as one action", async () => {
    const h = harness();
    await h.writes.writeFiles([
      { path: "src/a.ts", content: "export const a = 1;\n" },
      { path: "src/b.ts", content: "export const b = 1;\n" },
    ]);
    expect(await h.writes.undoTurn()).toEqual({ ok: true, errors: [] });
    expect(h.restores).toEqual([["src/a.ts", "src/b.ts"]]);
    expect(h.writes.turnWrites()).toEqual([]);
  });
});
