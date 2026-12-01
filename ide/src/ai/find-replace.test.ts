// The exact find/replace primitives behind edit_file (#262): the exact-once contract, the
// whole-file replace, and the candidate lines a not-found error points at.

import { describe, expect, it } from "vitest";

import {
  candidateLines,
  countOccurrences,
  lineCount,
  replaceAll,
  replaceOnce,
} from "./find-replace";

describe("countOccurrences", () => {
  it("counts non-overlapping matches", () => {
    expect(countOccurrences("aaaa", "aa")).toBe(2);
    expect(countOccurrences("const a = 1;\nconst a = 1;\n", "const a = 1;")).toBe(2);
    expect(countOccurrences("export const App = () => null;\n", "() => null")).toBe(1);
  });

  it("treats an empty fragment as no match instead of looping", () => {
    expect(countOccurrences("anything", "")).toBe(0);
  });

  it("counts across line boundaries", () => {
    expect(countOccurrences("a = 1;\nb = 2;\n", "1;\nb = 2")).toBe(1);
  });
});

describe("replaceOnce / replaceAll", () => {
  it("replaces only the first occurrence once", () => {
    expect(replaceOnce("a a a", "a", "b")).toBe("b a a");
  });

  it("replaces every occurrence", () => {
    expect(replaceAll("a a a", "a", "b")).toBe("b b b");
    // A replacement that contains the fragment must not be re-scanned.
    expect(replaceAll("x", "x", "xx")).toBe("xx");
  });

  it("leaves the content alone when the fragment is gone", () => {
    expect(replaceOnce("abc", "zzz", "y")).toBe("abc");
  });

  it("deletes a fragment when the replacement is empty", () => {
    expect(replaceAll("keep\ndrop me\nkeep\n", "drop me\n", "")).toBe("keep\nkeep\n");
  });
});

describe("lineCount", () => {
  it("does not count the empty line a trailing newline would open", () => {
    expect(lineCount("")).toBe(0);
    expect(lineCount("one\n")).toBe(1);
    expect(lineCount("one\ntwo\n")).toBe(2);
    expect(lineCount("one\ntwo")).toBe(2);
  });
});

describe("candidateLines", () => {
  const FILE = [
    "import { value } from './value';",
    "",
    "export const unused = 0;",
    "export function computeTotal(items: number[]): number {",
    "  return items.reduce((sum, item) => sum + item, 0);",
    "}",
  ].join("\n");

  it("points at the line that shares the fragment's identifiers", () => {
    const candidates = candidateLines(FILE, "export function computeSubtotal(items: number[]) {");
    expect(candidates[0]?.line).toBe(4);
    expect(candidates[0]?.text).toContain("computeTotal");
  });

  it("ignores short fragments that would match everywhere", () => {
    // The anchor has no identifier of three characters or more, so only itself is scored.
    expect(candidateLines("const a = 1;\n", "(){")).toEqual([]);
  });

  it("returns nothing when the file has no line in common", () => {
    expect(candidateLines("const a = 1;\n", "schema definition for posts")).toEqual([]);
  });

  it("caps the number of candidates and the width of each line", () => {
    const wide = "export const long = '" + "x".repeat(400) + "';";
    const candidates = candidateLines(
      ["export const a = 1;", "export const b = 2;", wide].join("\n"),
      "export const",
    );
    expect(candidates.length).toBeLessThanOrEqual(3);
    for (const candidate of candidates) expect(candidate.text.length).toBeLessThanOrEqual(160);
  });

  it("prefers the more specific line when several share the anchor", () => {
    const candidates = candidateLines(
      "export const value = 1;\nexport function valueOf(value: number) {\n",
      "export function valueOf(value: string) {",
    );
    expect(candidates[0]?.line).toBe(2);
  });
});
