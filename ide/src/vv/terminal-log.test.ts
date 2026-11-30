// The dev-server ring (#258, D-236): bounded, ANSI-free text of what the terminal showed.
//
// The fixture chunks are what a real install/vite boot prints: colours, CRLF line ends, a
// progress line rewritten with carriage returns, and one long line.

import { describe, expect, it } from "vitest";
import { TerminalLog } from "./terminal-log";

function logOf(chunks: readonly string[]): TerminalLog {
  const log = new TerminalLog();
  for (const chunk of chunks) log.append(chunk);
  return log;
}

describe("TerminalLog", () => {
  it("carries a line split across chunks and keeps the newest incomplete line", () => {
    const log = logOf(["Error: Fail", "ed to resolve import\nnext line"]);
    expect(log.tail(10, 1_000).lines).toEqual(["Error: Failed to resolve import", "next line"]);
  });

  it("does not turn a CRLF line end into a cursor rewind", () => {
    const log = logOf(["a\r\nb\r\n"]);
    expect(log.tail(10, 1_000).lines).toEqual(["a", "b"]);
  });

  it("strips ANSI colours and OSC hyperlinks", () => {
    const log = logOf([
      "\u001b[31m[vite] Internal server error\u001b[0m\r\n" +
        "\u001b]8;;http://example.test\u0007src/pages/index.tsx\u001b]8;;\u0007\r\n",
    ]);
    const text = log.tail(10, 1_000).lines.join("\n");
    expect(text).toContain("[vite] Internal server error");
    expect(text).toContain("src/pages/index.tsx");
    expect(text).not.toContain("\u001b");
  });

  it("reads a rewritten progress line as its final state", () => {
    const log = logOf(["installing\r10%\r50%\r100%\n"]);
    expect(log.tail(10, 1_000).lines).toEqual(["100%"]);
  });

  it("keeps at most the requested lines and says that older output exists", () => {
    const log = logOf([Array.from({ length: 500 }, (_, i) => "line-" + (i + 1)).join("\n") + "\n"]);
    const tail = log.tail(200, 64_000);
    expect(tail.lines).toHaveLength(200);
    expect(tail.lines[0]).toBe("line-301");
    expect(tail.lines[199]).toBe("line-500");
    expect(tail.truncated).toBe(true);
    expect(log.tail(500, 64_000).lines[0]).toBe("line-101");
  });

  it("drops whole lines to respect the character window, and cuts one huge line", () => {
    const wide = logOf([Array.from({ length: 100 }, () => "x".repeat(99)).join("\n") + "\n"]);
    const tail = wide.tail(200, 500);
    expect(tail.lines.length).toBeLessThanOrEqual(5);
    expect(tail.lines.join("\n").length).toBeLessThanOrEqual(500);
    expect(tail.truncated).toBe(true);

    const huge = logOf(["y".repeat(40_000) + "\n"]);
    const cut = huge.tail(10, 32_000);
    expect(cut.lines).toHaveLength(1);
    expect(cut.lines[0]).toHaveLength(32_000);
    expect(cut.truncated).toBe(true);
  });

  it("drops trailing blank lines but keeps the blank lines inside the output", () => {
    const log = logOf(["first\n\nsecond\n\n"]);
    expect(log.tail(10, 1_000).lines).toEqual(["first", "", "second"]);
  });
});
