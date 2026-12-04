import path from "node:path";

import { describe, expect, it } from "vitest";

import { evaluate, headline, isShippedPath, readManifests, verdict } from "./release-check.mjs";

/** The suite runs from packages/analyze (`pnpm test:scripts`), so never trust cwd. */
const REPO_ROOT = path.resolve(import.meta.dirname, "..");

describe("isShippedPath", () => {
  it("counts package sources and manifests", () => {
    expect(isShippedPath("packages/core/src/config.ts")).toBe(true);
    expect(isShippedPath("packages/core/package.json")).toBe(true);
  });

  it("ignores tests, fixtures and everything outside packages/", () => {
    expect(isShippedPath("packages/core/src/config.test.ts")).toBe(false);
    expect(isShippedPath("packages/core/src/test-fixtures/route.ts")).toBe(false);
    expect(isShippedPath("packages/core/src/route.test-fixtures.ts")).toBe(false);
    expect(isShippedPath("ide/src/ai/prompt.ts")).toBe(false);
    expect(isShippedPath("docs/RELEASING.md")).toBe(false);
  });
});

describe("headline", () => {
  it("reports the one version the manifests share", () => {
    expect(headline([{ version: "0.1.14" }, { version: "0.1.14" }])).toEqual({ version: "0.1.14", error: null });
  });

  it("refuses a set that disagrees, naming every version", () => {
    const result = headline([{ version: "0.1.14" }, { version: "0.1.13" }]);
    expect(result.version).toBeNull();
    expect(result.error).toContain("0.1.14");
    expect(result.error).toContain("0.1.13");
  });
});

describe("verdict", () => {
  const base = { ok: true, bumped: false, version: "0.1.13", manifests: 10 };

  it("passes when no shipped package file changed", () => {
    const outcome = verdict({ ...base, shipped: [] });
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toContain("no shipped packages/ change");
  });

  it("passes when a package changed and the manifests moved", () => {
    const outcome = verdict({ ...base, shipped: ["packages/core/src/config.ts"], bumped: true });
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toContain("0.1.13");
  });

  it("fails a shipped change with no bump, and names the files", () => {
    const outcome = verdict({ ...base, shipped: ["packages/core/src/config.ts"] });
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain("Bump all 10 manifests");
    expect(outcome.detail).toEqual(["packages/core/src/config.ts"]);
  });

  it("passes through a check that could not run", () => {
    const outcome = verdict({ ok: false, error: "cannot diff against origin/main" });
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain("origin/main");
  });
});

describe("readManifests", () => {
  it("reads every published manifest from the repository", () => {
    const manifests = readManifests(REPO_ROOT);
    expect(manifests.length).toBeGreaterThanOrEqual(10);
    expect(manifests.every((m) => m.name.startsWith("@facilis.dev/"))).toBe(true);
  });
});

describe("evaluate", () => {
  it("fails closed when the base ref does not exist", () => {
    const result = evaluate(REPO_ROOT, "no-such-ref-for-this-test");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("no-such-ref-for-this-test");
  });

  it("computes a range against HEAD", () => {
    const result = evaluate(REPO_ROOT, "HEAD");
    expect(result.ok).toBe(true);
    expect(result.shipped).toEqual([]);
    expect(result.manifests).toBeGreaterThanOrEqual(10);
  });
});
