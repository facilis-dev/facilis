import { describe, expect, it } from "vitest";

import { analyzeSources } from "./analysis-fixtures";
import { loadProjectContext, type PatchContextHost } from "./patch-context";

const ANALYSIS = analyzeSources(new Map());

const SOURCES: Record<string, string> = {
  "package.json": JSON.stringify({ dependencies: { react: "19.3.1" } }),
  "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "~/*": ["./*"] } } }),
  "facilis.config.ts": "export default {};\n",
};

function host(overrides: Partial<PatchContextHost> = {}): PatchContextHost {
  return {
    files: () => ["facilis.config.ts", "db/schema.ts", "src/app.tsx"],
    read: async (path) => SOURCES[path] ?? "",
    syntaxChecker: () => ({ check: async () => [] }),
    analyze: async () => ({ before: ANALYSIS, after: ANALYSIS }),
    ...overrides,
  };
}

describe("loadProjectContext", () => {
  it("reads only the two raw sources the analyzer does not model", async () => {
    const loaded = await loadProjectContext(host());
    expect(Object.keys(loaded.sources).sort()).toEqual(["package.json", "tsconfig.json"]);
    expect(loaded.sources["package.json"]).toContain("react");
    expect(loaded.checker).not.toBeNull();
  });

  it("treats an unreadable project as empty base material", async () => {
    const loaded = await loadProjectContext(
      host({
        files: () => [],
        read: async () => {
          throw new Error("missing");
        },
      }),
    );
    expect(loaded.sources).toEqual({});
    expect(loaded.checker).not.toBeNull();
  });
});
