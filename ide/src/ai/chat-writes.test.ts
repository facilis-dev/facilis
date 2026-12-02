import { describe, expect, it } from "vitest";

import type { Analysis, FilePatch, SyntaxChecker } from "@facilis.dev/ai";
import { overlayPatches } from "@/facilis/patch-analysis";
import type { ApplyPatchInput, ApplyPatchResult } from "@/facilis/apply-patch";
import { analyzeSources } from "./analysis-fixtures";
import {
  createChatWrites,
  MAX_WRITE_CHARS,
  type ChatWrites,
  type ChatWritesHost,
  type WriteOutcome,
} from "./chat-writes";
import type { ChatGitGateFailure, GitGate, GitSafety } from "./types";

const APP = "export const App = () => null;\n";
const CHECKED: SyntaxChecker = { check: async () => [] };
const emptyAnalysis = (): Analysis => analyzeSources(new Map());

const APP_PATH = "src/App.tsx";

const CLEAN_GATE: GitGate = { ok: true, head: "0123456789abcdef" };

interface Harness {
  host: ChatWritesHost;
  writes: ChatWrites;
  analyzes: { patches: readonly FilePatch[]; overlay: readonly FilePatch[] }[];
  applyCalls: ApplyPatchInput[];
  restores: string[][];
  gateCalls(): number;
  setGate(gate: GitGate): void;
}

interface HarnessOptions {
  gate?: GitGate;
  restore?: { ok: boolean; errors: string[] };
  apply?: (input: ApplyPatchInput) => Promise<ApplyPatchResult>;
  analyze?: (
    patches: readonly FilePatch[],
    overlay: readonly FilePatch[],
  ) => {
    before: Analysis;
    after: Analysis;
  };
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

function harness(overrides: Partial<ChatWritesHost> = {}, options: HarnessOptions = {}): Harness {
  const analyzes: Harness["analyzes"] = [];
  const applyCalls: ApplyPatchInput[] = [];
  const restores: string[][] = [];
  let gate: GitGate = options.gate ?? CLEAN_GATE;
  let gateCalls = 0;
  const restore = options.restore ?? { ok: true, errors: [] };
  const safety: GitSafety = {
    async gate() {
      gateCalls += 1;
      return gate;
    },
    async commitAll() {
      return { ok: true };
    },
    async init() {
      return { ok: true };
    },
    async restore(paths) {
      restores.push([...paths]);
      return restore;
    },
  };
  const algorithm =
    options.analyze ?? (() => ({ before: emptyAnalysis(), after: emptyAnalysis() }));
  const host: ChatWritesHost = {
    root: () => "/projects/app",
    bridge: { request: async () => ({ ok: true }) },
    manifestBase: () => null,
    files: () => [APP_PATH],
    read: async (path) => (path === APP_PATH ? APP : ""),
    syntaxChecker: () => CHECKED,
    async analyze(patches, _signal, overlay = []) {
      analyzes.push({ patches: [...patches], overlay: [...overlay] });
      return algorithm(patches, overlay);
    },
    safety,
    ...overrides,
  };
  const writes = createChatWrites(host, {
    apply: async (input) => {
      applyCalls.push(input);
      return (options.apply ?? defaultApply)(input);
    },
  });
  return {
    host,
    writes,
    analyzes,
    applyCalls,
    restores,
    gateCalls: () => gateCalls,
    setGate: (next) => {
      gate = next;
    },
  };
}

function findingRules(outcome: WriteOutcome): string[] {
  if (outcome.ok || !("errors" in outcome)) return [];
  return outcome.errors.flatMap((entry) =>
    typeof entry === "object" && entry !== null && !Array.isArray(entry) && "rule" in entry
      ? [String(entry.rule)]
      : [],
  );
}

function findingMessage(outcome: WriteOutcome): string {
  if (outcome.ok || !("errors" in outcome)) return "";
  return outcome.errors
    .map((entry) =>
      typeof entry === "object" && entry !== null && !Array.isArray(entry) && "message" in entry
        ? String(entry.message)
        : "",
    )
    .join(" ");
}

function dryRunRules(dry: { errors: readonly unknown[] }): string[] {
  return dry.errors.flatMap((entry) =>
    typeof entry === "object" && entry !== null && !Array.isArray(entry) && "rule" in entry
      ? [String(entry.rule)]
      : [],
  );
}

const DIRTY: ChatGitGateFailure = {
  code: "dirty-tree",
  changes: [{ path: "src/App.tsx", letter: "M" }],
};

describe("createChatWrites git gate", () => {
  it("refuses the first write while the tree is dirty and reports the failure once", async () => {
    const h = harness({}, { gate: { ok: false, failure: DIRTY } });
    const outcome = await h.writes.writeFile("src/new.ts", "export const value = 1;\n");
    expect(outcome).toEqual({ ok: false, path: "src/new.ts", git: DIRTY });
    expect(h.analyzes).toHaveLength(0);
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.takeGateFailure()).toEqual(DIRTY);
    expect(h.writes.takeGateFailure()).toBeNull();
  });

  it("re-checks a refused gate on retry, so commit-and-continue can succeed", async () => {
    const h = harness({}, { gate: { ok: false, failure: { code: "no-head" } } });
    expect((await h.writes.writeFile("src/a.ts", "export const a = 1;\n")).ok).toBe(false);
    h.setGate(CLEAN_GATE);
    const retry = await h.writes.writeFile("src/a.ts", "export const a = 1;\n");
    expect(retry.ok).toBe(true);
    expect(h.gateCalls()).toBe(2);
  });
});

describe("createChatWrites write_file", () => {
  it("validates, applies and journals a clean write", async () => {
    const h = harness();
    const content = "export const value = 1;\n";
    const outcome = await h.writes.writeFile("src/value.ts", content);
    expect(outcome).toEqual({
      ok: true,
      path: "src/value.ts",
      action: "create",
      bytes: content.length,
      destructive: false,
      added: 1,
      removed: 0,
    });
    expect(h.gateCalls()).toBe(1);
    expect(h.analyzes).toHaveLength(1);
    expect(h.analyzes[0]?.overlay).toEqual([]);
    const input = h.applyCalls[0];
    expect(input?.patches).toEqual([{ path: "src/value.ts", action: "create", content }]);
    expect(input?.requiresConfirmation).toBe(true);
    expect(input?.context).toBeDefined();
    expect(h.writes.turnWrites()).toEqual([
      {
        files: [{ path: "src/value.ts", action: "create", added: 1, removed: 0 }],
        destructive: false,
      },
    ]);
  });

  it("feeds the turn's earlier writes to the analyzer as the overlay", async () => {
    const h = harness();
    const first = "export const one = 1;\n";
    await h.writes.writeFile("src/one.ts", first);
    await h.writes.writeFile("src/two.ts", "export const two = 2;\n");
    expect(h.gateCalls()).toBe(1);
    expect(h.analyzes[1]?.overlay).toEqual([
      { path: "src/one.ts", action: "create", content: first },
    ]);
    expect(h.writes.turnWrites()).toHaveLength(2);
  });

  it("updates an existing file and counts the changed lines", async () => {
    const h = harness();
    const outcome = await h.writes.writeFile(
      APP_PATH,
      "export const App = () => null;\nexport const x = 1;\n",
    );
    expect(outcome).toMatchObject({ ok: true, action: "update", added: 1, removed: 0 });
  });

  it("returns validator findings as data and never applies", async () => {
    const h = harness({
      syntaxChecker: () => ({
        check: async () => [{ line: 1, column: 1, message: "Unexpected token" }],
      }),
    });
    const outcome = await h.writes.writeFile("src/broken.ts", "export const = ;\n");
    expect(outcome.ok).toBe(false);
    expect(findingRules(outcome)).toContain("ts-parse");
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.turnWrites()).toHaveLength(0);
    expect(h.writes.outage()).toBe(false);
  });

  it("marks a validator outage instead of asking the model to repair", async () => {
    const h = harness(
      {},
      {
        analyze: () => {
          throw new Error("analyzer worker did not become ready");
        },
      },
    );
    const outcome = await h.writes.writeFile("src/a.ts", "export const a = 1;\n");
    expect(findingRules(outcome)).toEqual(["project-analysis"]);
    expect(h.writes.outage()).toBe(true);
    expect(h.applyCalls).toHaveLength(0);
    h.writes.beginTurn();
    expect(h.writes.outage()).toBe(false);
  });

  it("refuses an unsafe path and an over-cap write before validating", async () => {
    const h = harness();
    expect(findingRules(await h.writes.writeFile("../outside.ts", "x\n"))).toEqual([
      "file-path-allowed",
    ]);
    expect(
      findingRules(await h.writes.writeFile("src/huge.ts", "x".repeat(MAX_WRITE_CHARS + 1))),
    ).toEqual(["file-content-cap"]);
    expect(h.analyzes).toHaveLength(0);
    expect(h.applyCalls).toHaveLength(0);
  });

  it("reports a kernel write failure as findings and journals nothing", async () => {
    const h = harness(
      {},
      {
        apply: async () => ({
          ok: false,
          validation: { ok: true, errors: [], warnings: [] },
          written: [],
          deleted: [],
          revision: null,
          errors: ["src/a.ts: kernel refused"],
        }),
      },
    );
    const outcome = await h.writes.writeFile("src/a.ts", "export const a = 1;\n");
    expect(findingRules(outcome)).toEqual(["apply-failed"]);
    expect(h.writes.turnWrites()).toHaveLength(0);
  });
});

const SCHEMA = `import { pgTable, text, uuid } from "drizzle-orm/pg-core";

// system-only: fixture table, reached only through the audited system identity (D-211)
export const todos = pgTable("todos", {
  id: uuid("id").primaryKey(),
  title: text("title").notNull(),
});
`;

const PACKAGE = JSON.stringify({ dependencies: { "drizzle-orm": "^0.44.0" } }, null, 2) + "\n";

function schemaHarness(extra: Partial<ChatWritesHost> = {}): Harness {
  const sources = new Map([
    ["db/schema.ts", SCHEMA],
    ["package.json", PACKAGE],
  ]);
  return harness(
    {
      files: () => [...sources.keys()],
      read: async (path) => sources.get(path) ?? "",
      ...extra,
    },
    {
      analyze: (patches, overlay) => {
        const base = overlayPatches(sources, overlay);
        return {
          before: analyzeSources(base),
          after: analyzeSources(overlayPatches(base, patches)),
        };
      },
    },
  );
}

describe("createChatWrites edit_file", () => {
  it("replaces an exact fragment and journals the merged file", async () => {
    const h = harness();
    const outcome = await h.writes.editFile(APP_PATH, "() => null", "() => 42");
    expect(outcome).toEqual({
      ok: true,
      path: APP_PATH,
      action: "update",
      bytes: "export const App = () => 42;\n".length,
      destructive: false,
      added: 1,
      removed: 1,
    });
    expect(h.applyCalls[0]?.patches).toEqual([
      { path: APP_PATH, action: "update", content: "export const App = () => 42;\n" },
    ]);
    expect(h.writes.turnWrites()).toEqual([
      {
        files: [{ path: APP_PATH, action: "update", added: 1, removed: 1 }],
        destructive: false,
      },
    ]);
    expect(await h.writes.undoTurn()).toEqual({ ok: true, errors: [] });
    expect(h.restores).toEqual([[APP_PATH]]);
  });

  it("anchors on this turn's earlier write, not the disk", async () => {
    const h = harness();
    await h.writes.writeFile("src/value.ts", "export const one = 1;\n");
    const outcome = await h.writes.editFile("src/value.ts", "one = 1", "one = 2");
    expect(outcome).toMatchObject({ ok: true, path: "src/value.ts", action: "update" });
    expect(h.applyCalls[1]?.patches[0]?.content).toBe("export const one = 2;\n");
  });

  it("refuses a file that does not exist", async () => {
    const h = harness();
    const outcome = await h.writes.editFile("src/missing.ts", "a", "b");
    expect(findingRules(outcome)).toEqual(["edit-file-missing"]);
    expect(h.analyzes).toHaveLength(0);
    expect(h.applyCalls).toHaveLength(0);
  });

  it("names the line count and the closest lines when find matches nothing", async () => {
    const h = harness();
    const outcome = await h.writes.editFile(
      APP_PATH,
      "export const Application = () => null;",
      "x",
    );
    expect(findingRules(outcome)).toEqual(["edit-find-not-found"]);
    const message = findingMessage(outcome);
    expect(message).toContain("(1 lines)");
    expect(message).toContain("closest lines");
    expect(message).toContain("export const App = () => null;");
    expect(h.applyCalls).toHaveLength(0);
  });

  it("says so when no line resembles the fragment", async () => {
    const h = harness();
    const outcome = await h.writes.editFile(APP_PATH, 'pgTable("posts"', "x");
    expect(findingMessage(outcome)).toContain("no line in the file resembles the fragment");
  });

  it("refuses an ambiguous find and names the count", async () => {
    const h = harness({
      files: () => [APP_PATH],
      read: async () => "const a = 1;\nconst a = 1;\n",
    });
    const outcome = await h.writes.editFile(APP_PATH, "const a = 1;", "const a = 2;");
    expect(findingRules(outcome)).toEqual(["edit-find-ambiguous"]);
    expect(findingMessage(outcome)).toContain("2 times");
    expect(h.analyzes).toHaveLength(0);
    expect(h.applyCalls).toHaveLength(0);
  });

  it("replaces every occurrence with all: true", async () => {
    const h = harness({
      files: () => [APP_PATH],
      read: async () => "const a = 1;\nconst a = 1;\n",
    });
    const outcome = await h.writes.editFile(APP_PATH, "const a = 1;", "const a = 2;", true);
    expect(outcome).toMatchObject({ ok: true, path: APP_PATH, action: "update" });
    expect(h.applyCalls[0]?.patches[0]?.content).toBe("const a = 2;\nconst a = 2;\n");
  });

  it("refuses an unsafe path and an over-cap result before validating", async () => {
    const unsafe = harness();
    expect(findingRules(await unsafe.writes.editFile("../outside.ts", "a", "b"))).toEqual([
      "file-path-allowed",
    ]);
    const overCap = harness({ files: () => [APP_PATH], read: async () => "seed\n" });
    expect(
      findingRules(await overCap.writes.editFile(APP_PATH, "seed", "x".repeat(MAX_WRITE_CHARS))),
    ).toEqual(["file-content-cap"]);
    expect(overCap.analyzes).toHaveLength(0);
    expect(overCap.applyCalls).toHaveLength(0);
  });
});

describe("createChatWrites validateWrite", () => {
  it("returns the findings a refused write_file would, writing and journaling nothing", async () => {
    const h = harness({
      syntaxChecker: () => ({
        check: async () => [{ line: 1, column: 1, message: "Unexpected token" }],
      }),
    });
    const dry = await h.writes.validateWrite("src/broken.ts", "export const = ;\n");
    expect(dry).toMatchObject({
      ok: false,
      path: "src/broken.ts",
      destructive: false,
      surface: false,
    });
    expect(dryRunRules(dry)).toContain("ts-parse");
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.turnWrites()).toHaveLength(0);
    expect(h.writes.takeSchemaConfirmation()).toBeNull();
    expect(h.writes.takeSurfaceConfirmation()).toBeNull();
  });

  it("never consumes the clean-tree checkpoint", async () => {
    const h = harness();
    const dry = await h.writes.validateWrite("src/a.ts", "export const a = 1;\n");
    expect(dry.ok).toBe(true);
    expect(h.gateCalls()).toBe(0);
    await h.writes.writeFile("src/a.ts", "export const a = 1;\n");
    expect(h.gateCalls()).toBe(1);
  });

  it("validates against this turn's overlay", async () => {
    const h = harness();
    await h.writes.writeFile("src/value.ts", "export const one = 1;\n");
    const dry = await h.writes.validateWrite("src/value.ts", "export const one = 2;\n");
    expect(dry.ok).toBe(true);
    expect(h.analyzes.at(-1)?.overlay).toEqual([
      { path: "src/value.ts", action: "create", content: "export const one = 1;\n" },
    ]);
  });

  it("reports the confirmation a real write would need", async () => {
    const h = schemaHarness();
    const block =
      'export const todos = pgTable("todos", {\n  id: uuid("id").primaryKey(),\n  title: text("title").notNull(),\n});\n';
    const dry = await h.writes.validateWrite("db/schema.ts", SCHEMA.replace(block, ""));
    expect(dry).toMatchObject({ ok: true, destructive: true, surface: false });
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.turnWrites()).toHaveLength(0);
  });

  it("refuses an unsafe path and an over-cap content as findings", async () => {
    const h = harness();
    const unsafe = await h.writes.validateWrite("../outside.ts", "x");
    expect(dryRunRules(unsafe)).toEqual(["file-path-allowed"]);
    const overCap = await h.writes.validateWrite("src/a.ts", "x".repeat(MAX_WRITE_CHARS + 1));
    expect(dryRunRules(overCap)).toEqual(["file-content-cap"]);
    expect(h.analyzes).toHaveLength(0);
  });

  it("reports an analyzer outage without ending the turn as one", async () => {
    const h = harness(
      {},
      {
        analyze: () => {
          throw new Error("analyzer worker did not become ready");
        },
      },
    );
    const dry = await h.writes.validateWrite("src/a.ts", "export const a = 1;\n");
    expect(dry.ok).toBe(false);
    expect(dryRunRules(dry)).toEqual(["project-analysis"]);
    // A read-only check changes no turn state: the write that follows still decides the outage.
    expect(h.writes.outage()).toBe(false);
    expect(h.applyCalls).toHaveLength(0);
  });
});

describe("createChatWrites schema confirmation", () => {
  it("holds a destructive write for the user and writes nothing", async () => {
    const h = schemaHarness();
    const outcome = await h.writes.deleteFile("db/schema.ts");
    expect(outcome).toMatchObject({ ok: false, path: "db/schema.ts" });
    expect("confirmation" in outcome && outcome.confirmation.changes.length > 0).toBe(true);
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.turnWrites()).toHaveLength(0);
    expect(h.writes.takeSchemaConfirmation()?.changes).toContain('drops table "todos"');
  });

  it("pauses an edit that drops a table and applies the merged file once confirmed", async () => {
    const h = schemaHarness();
    const block =
      'export const todos = pgTable("todos", {\n  id: uuid("id").primaryKey(),\n  title: text("title").notNull(),\n});\n';
    const outcome = await h.writes.editFile("db/schema.ts", block, "");
    expect(outcome).toMatchObject({ ok: false, path: "db/schema.ts" });
    expect("confirmation" in outcome && outcome.confirmation.changes).toContain(
      'drops table "todos"',
    );
    expect(h.applyCalls).toHaveLength(0);
    const applied = await h.writes.applyPending();
    expect(applied).toMatchObject({ ok: true, path: "db/schema.ts", action: "update" });
    expect(h.applyCalls[0]?.patches[0]?.content).not.toContain('pgTable("todos"');
    expect(h.writes.turnWrites()).toEqual([
      {
        files: [expect.objectContaining({ path: "db/schema.ts", action: "update" })],
        destructive: true,
      },
    ]);
  });

  it("refuses an edit while a confirmation is pending", async () => {
    const h = schemaHarness();
    await h.writes.deleteFile("db/schema.ts");
    const blocked = await h.writes.editFile(
      "db/schema.ts",
      'title: text("title")',
      'title: text("title").notNull()',
    );
    expect(blocked).toMatchObject({ ok: false, path: "db/schema.ts" });
    expect("confirmation" in blocked && blocked.confirmation.changes).toContain(
      'drops table "todos"',
    );
    expect(h.applyCalls).toHaveLength(0);
    expect(h.writes.turnWrites()).toHaveLength(0);
  });

  it("applies the held write once confirmed and records the consent", async () => {
    const written: { path: string; contents: string }[] = [];
    const h = schemaHarness({
      bridge: {
        request: async (type, extra) => {
          if (type === "vv-write") written.push(extra as { path: string; contents: string });
          return { ok: true };
        },
      },
    });
    await h.writes.deleteFile("db/schema.ts");
    const applied = await h.writes.applyPending();
    expect(applied).toMatchObject({ ok: true, path: "db/schema.ts", action: "delete" });
    expect(h.applyCalls[0]?.patches).toEqual([{ path: "db/schema.ts", action: "delete" }]);
    expect(h.writes.turnWrites()).toEqual([
      {
        files: [expect.objectContaining({ path: "db/schema.ts", action: "delete" })],
        destructive: true,
      },
    ]);
    const marker = written.find((entry) => entry.path.endsWith("schema-approvals.json"));
    expect(JSON.parse(marker?.contents ?? "{}")).toEqual({ approved: ['drops table "todos"'] });
  });

  it("refuses every other write while the confirmation is pending", async () => {
    const h = schemaHarness();
    await h.writes.deleteFile("db/schema.ts");
    const other = await h.writes.writeFile("src/other.ts", "export const other = 1;\n");
    expect(other.ok).toBe(false);
    expect("confirmation" in other).toBe(true);
    expect(h.applyCalls).toHaveLength(0);
  });

  it("applies a non-destructive schema change directly", async () => {
    const h = schemaHarness();
    const outcome = await h.writes.writeFile(
      "db/schema.ts",
      SCHEMA + "export const extra = true;\n",
    );
    expect(outcome).toMatchObject({ ok: true, path: "db/schema.ts", destructive: false });
    expect(h.applyCalls).toHaveLength(1);
  });
});

describe("createChatWrites undoTurn", () => {
  it("restores exactly the journaled paths, once", async () => {
    const h = harness();
    await h.writes.writeFile("src/a.ts", "export const a = 1;\n");
    await h.writes.writeFile("src/b.ts", "export const b = 1;\n");
    await h.writes.deleteFile(APP_PATH);
    expect(await h.writes.undoTurn()).toEqual({ ok: true, errors: [] });
    expect(h.restores).toEqual([["src/a.ts", "src/b.ts", APP_PATH]]);
    expect(h.writes.turnWrites()).toEqual([]);
    expect(await h.writes.undoTurn()).toEqual({ ok: true, errors: [] });
    expect(h.restores).toHaveLength(1);
  });

  it("surfaces restore failures without retrying blindly", async () => {
    const h = harness({}, { restore: { ok: false, errors: ["git restore failed at src/a.ts"] } });
    await h.writes.writeFile("src/a.ts", "export const a = 1;\n");
    expect(await h.writes.undoTurn()).toEqual({
      ok: false,
      errors: ["git restore failed at src/a.ts"],
    });
    expect(h.restores).toHaveLength(1);
  });
});
