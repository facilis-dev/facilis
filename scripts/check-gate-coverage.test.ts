import { describe, expect, it } from "vitest";

import { globMatches, includePatterns, testCovers } from "./check-gate-coverage.mjs";

describe("globMatches", () => {
  it("lets ** span directories and * stay inside one", () => {
    expect(globMatches("packages/x/server/routes/a.get.ts", "packages/**/*.ts")).toBe(true);
    expect(globMatches("packages/x/a.ts", "packages/**/*.ts")).toBe(true);
    expect(globMatches("packages/x/a.ts", "packages/*/*.ts")).toBe(true);
    expect(globMatches("packages/x/y/a.ts", "packages/*/*.ts")).toBe(false);
  });

  it("matches the allowlist and ignore shapes", () => {
    expect(globMatches("spikes/a/b.mjs", "spikes/**")).toBe(true);
    expect(globMatches("scripts/a.mjs", "scripts/**/*.ts")).toBe(false);
    expect(globMatches("node_modules/x/y.js", "**/node_modules/**")).toBe(true);
  });
});

describe("includePatterns", () => {
  it("reads the literal include array of a Vitest config", () => {
    expect(
      includePatterns("config", 'test: { include: ["**/*.test.ts", "**/*.test.tsx"] }'),
    ).toEqual(["**/*.test.ts", "**/*.test.tsx"]);
  });

  it("falls back to the Vitest default when the config has no include", () => {
    expect(includePatterns("config", "export default { test: { css: true } }")).toBeNull();
  });

  it("fails loudly when the array holds no literal pattern", () => {
    expect(() => includePatterns("config", "test: { include: [SUITE] }")).toThrow(
      /include patterns/,
    );
  });
});

describe("testCovers", () => {
  const project = { root: "examples/todo-app", include: ["**/*.test.ts"] };

  it("covers a test wherever it moved inside the app", () => {
    expect(testCovers([project], "examples/todo-app/server/routes/todos.test.ts")).toBe(true);
  });

  it("does not cover a test outside the project", () => {
    expect(testCovers([project], "examples/other-app/server/todos.test.ts")).toBe(false);
  });
});
