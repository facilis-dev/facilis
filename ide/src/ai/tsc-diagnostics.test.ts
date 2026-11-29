import { describe, expect, it } from "vitest";

import { MAX_DIAGNOSTICS, parseTscDiagnostics } from "./tsc-diagnostics";

const ROOT = "/home/user/projects/app";

describe("parseTscDiagnostics", () => {
  it("parses the plain format and makes project paths relative", () => {
    const output = [
      "src/app.ts(3,10): error TS2304: Cannot find name 'foo'.",
      `${ROOT}/src/db/client.ts(12,5): error TS2322: Type 'string' is not assignable.`,
      "Found 2 errors in 2 files.",
    ].join("\n");
    const parsed = parseTscDiagnostics(output, { root: ROOT });
    expect(parsed.truncated).toBe(false);
    expect(parsed.errors).toEqual([
      {
        file: "src/app.ts",
        line: 3,
        column: 10,
        code: "TS2304",
        message: "Cannot find name 'foo'.",
      },
      {
        file: "src/db/client.ts",
        line: 12,
        column: 5,
        code: "TS2322",
        message: "Type 'string' is not assignable.",
      },
    ]);
  });

  it("parses the pretty format and skips the source excerpt lines", () => {
    const output = [
      "src/app.ts:7:3 - error TS2551: Property 'titel' does not exist on type 'Todo'.",
      "",
      "7   return todo.titel;",
      "            ~~~~~",
      "",
      "  'title' is declared here.",
      "Found 1 error in src/app.ts:7",
    ].join("\n");
    const parsed = parseTscDiagnostics(output);
    expect(parsed.errors).toEqual([
      {
        file: "src/app.ts",
        line: 7,
        column: 3,
        code: "TS2551",
        message: "Property 'titel' does not exist on type 'Todo'.",
      },
    ]);
  });

  it("keeps a locationless config error and redacts a secret in a message", () => {
    const output = [
      "error TS5083: Cannot read file '/home/user/projects/app/tsconfig.json'.",
      'src/env.ts(2,11): error TS2322: password = "hunter2" is not assignable.',
    ].join("\n");
    const parsed = parseTscDiagnostics(output);
    expect(parsed.errors).toHaveLength(2);
    expect(parsed.errors[0]).toEqual({
      file: "(project)",
      code: "TS5083",
      message: "Cannot read file '/home/user/projects/app/tsconfig.json'.",
    });
    expect(parsed.errors[1]?.message).not.toContain("hunter2");
    expect(parsed.errors[1]?.message).toContain("[redacted]");
  });

  it("caps the first 50 diagnostics and flags the truncation", () => {
    const output = Array.from(
      { length: 60 },
      (_unused, index) => `src/f${index}.ts(1,1): error TS1000: failure ${index}.`,
    ).join("\n");
    const parsed = parseTscDiagnostics(output);
    expect(parsed.errors).toHaveLength(MAX_DIAGNOSTICS);
    expect(parsed.truncated).toBe(true);
    expect(parsed.errors[0]?.message).toBe("failure 0.");
  });

  it("returns no diagnostic for a clean run or for unrelated output", () => {
    expect(parseTscDiagnostics("")).toEqual({ errors: [], truncated: false });
    expect(parseTscDiagnostics("Cannot find module 'tsc'")).toEqual({
      errors: [],
      truncated: false,
    });
  });
});
