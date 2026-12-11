import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  compareVersions,
  evaluate,
  isDevelopmentVersion,
  isShippedPath,
  markerProblems,
  nextDevelopmentVersion,
  parseVersion,
  readManifests,
  verdict,
} from "./release-check.mjs";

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

describe("development markers", () => {
  it("parses a release and a -dev marker", () => {
    expect(parseVersion("0.1.22")).toEqual({ parts: [0, 1, 22], prerelease: null });
    expect(parseVersion("0.1.22-dev")).toEqual({ parts: [0, 1, 22], prerelease: "dev" });
    expect(parseVersion("nope")).toBeNull();
  });

  it("treats only a prerelease suffix as a development marker", () => {
    expect(isDevelopmentVersion("0.1.22-dev")).toBe(true);
    expect(isDevelopmentVersion("0.1.22")).toBe(false);
    expect(isDevelopmentVersion("nope")).toBe(false);
  });

  it("orders a final version above its development marker", () => {
    expect(compareVersions("0.1.22", "0.1.22-dev")).toBeGreaterThan(0);
    expect(compareVersions("0.1.22-dev", "0.1.21")).toBeGreaterThan(0);
    expect(compareVersions("0.1.22-dev", "0.1.22-dev")).toBe(0);
  });

  it("names the next version after a released one", () => {
    expect(nextDevelopmentVersion("0.1.21")).toBe("0.1.22-dev");
  });
});

describe("markerProblems", () => {
  const pkg = (overrides = {}) => ({
    file: "packages/core/package.json",
    name: "@facilis.dev/core",
    version: "0.1.22-dev",
    baseVersion: "0.1.21",
    changed: true,
    development: true,
    ...overrides,
  });

  it("accepts a changed package on a -dev version above the released one", () => {
    expect(markerProblems([pkg()])).toEqual([]);
  });

  it("accepts a brand-new package's first marker", () => {
    expect(markerProblems([pkg({ baseVersion: null })])).toEqual([]);
  });

  it("rejects a changed package that keeps its released version", () => {
    const [problem] = markerProblems([pkg({ version: "0.1.21", development: false })]);
    expect(problem.message).toContain("mark the next version with -dev (e.g. 0.1.22-dev)");
  });

  it("rejects a marker that is not above the released version", () => {
    const [problem] = markerProblems([pkg({ version: "0.1.21-dev" })]);
    expect(problem.message).toContain("must be above the released 0.1.21");
  });

  it("ignores a package this change did not touch", () => {
    expect(
      markerProblems([pkg({ changed: false, version: "0.1.21", development: false })]),
    ).toEqual([]);
  });
});

describe("verdict", () => {
  const shipped = ["packages/core/src/config.ts"];
  const marked = {
    ok: true,
    shipped,
    packages: [{ name: "@facilis.dev/core", version: "0.1.22-dev", changed: true }],
    problems: [],
  };

  it("passes when no shipped package file changed", () => {
    const outcome = verdict({ ...marked, shipped: [], packages: [] });
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toContain("no shipped packages/ change");
  });

  it("passes when every changed package carries a -dev marker", () => {
    const outcome = verdict(marked);
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toContain("@facilis.dev/core@0.1.22-dev");
  });

  it("fails a shipped change without a marker, and names the packages", () => {
    const outcome = verdict({
      ok: false,
      shipped,
      packages: [],
      problems: [
        { name: "@facilis.dev/core", message: "@facilis.dev/core changed but keeps 0.1.21" },
      ],
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain("-dev");
    expect(outcome.message).toContain("1 changed package(s)");
    expect(outcome.detail).toEqual(["@facilis.dev/core changed but keeps 0.1.21"]);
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
