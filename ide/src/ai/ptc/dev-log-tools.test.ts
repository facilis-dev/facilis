// The dev_logs tool (#258, D-236): the dev server's own output, read-only.
//
// The router fixture is the same host the other tool families use, plus the dev-log seam. The
// error chunk is a real Vite import-analysis failure: a compile error introduced in a file is
// exactly what the next call must show (acceptance criterion 3).

import { describe, expect, it } from "vitest";
import { TerminalLog } from "@/vv/terminal-log";
import { analyzeHostFiles } from "../analysis-fixtures";
import { createDevLogAccess, type DevLogAccess, type DevLogTail } from "../dev-log-access";
import type { PatchValidationHost } from "../patch-validation";
import type { DevLogToolHost } from "./dev-log-tools";
import { isPtcToolError, type PtcJson } from "./protocol";
import { createToolRouter } from "./tools";

const ROOT = "/home/user/projects/alpha";

/** The failure Vite prints when a file imports a module that is not there. */
const COMPILE_ERROR = [
  "\u001b[2m21:30:04\u001b[22m \u001b[31m[vite] Internal server error: Failed to resolve import " +
    '"./missing" from "src/pages/index.tsx". Does the file exist?\u001b[0m',
  "  Plugin: vite:import-analysis",
  "  File: " + ROOT + "/src/pages/index.tsx:7:24",
].join("\r\n");

function access(
  log: TerminalLog,
  options: { ready?: boolean; running?: boolean } = {},
): DevLogAccess {
  return createDevLogAccess({
    root: () => ROOT,
    kernelReady: () => options.ready ?? true,
    tail: (_root, maxLines, maxChars): DevLogTail => ({
      running: options.running ?? true,
      ...log.tail(maxLines, maxChars),
    }),
  });
}

function host(devLogs?: DevLogAccess): PatchValidationHost & DevLogToolHost {
  const files = () => ["facilis.config.ts", "src/App.tsx"];
  const read = async (path: string) =>
    path === "src/App.tsx" ? "export const App = () => null;\n" : "";
  const base: PatchValidationHost = {
    files,
    read,
    manifestBase: () => null,
    syntaxChecker: () => ({ check: async () => [] }),
    analyze: (patches) => analyzeHostFiles(files(), read, patches),
  };
  return devLogs === undefined ? base : { ...base, devLogs };
}

async function call(name: string, args: unknown, devLogs?: DevLogAccess): Promise<PtcJson> {
  return createToolRouter(host(devLogs)).execute({ name, args }, {});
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

describe("dev_logs", () => {
  it("is advertised only when the host has the dev-log seam", () => {
    const withSeam = createToolRouter(host(access(new TerminalLog())))
      .specs()
      .map((spec) => spec.name);
    const without = createToolRouter(host())
      .specs()
      .map((spec) => spec.name);
    expect(withSeam).toContain("dev_logs");
    expect(without).not.toContain("dev_logs");
  });

  it("returns a compile error introduced in a file on the next call, ANSI-free", async () => {
    const log = new TerminalLog();
    log.append("VITE v8.3.5  ready in 412 ms\r\n");
    log.append(COMPILE_ERROR + "\r\n");
    const result = (await call("dev_logs", {}, access(log))) as {
      running: boolean;
      lines: string[];
      truncated: boolean;
    };
    expect(result.running).toBe(true);
    expect(result.truncated).toBe(false);
    const text = result.lines.join("\n");
    expect(text).toContain("Failed to resolve import");
    expect(text).toContain("src/pages/index.tsx:7:24");
    expect(text).not.toContain("\u001b");
  });

  it("reports a dead dev server as running: false but keeps its last words", async () => {
    const log = new TerminalLog();
    log.append("npm ERR! code ENOENT could not read package.json\r\n");
    const result = (await call("dev_logs", {}, access(log, { running: false }))) as {
      running: boolean;
      lines: string[];
    };
    expect(result.running).toBe(false);
    expect(result.lines.join("\n")).toContain("ENOENT");
  });

  it("answers { running: false } as data when the kernel is down", async () => {
    const off = createDevLogAccess({
      root: () => ROOT,
      kernelReady: () => false,
      tail: () => {
        throw new Error("a down kernel must not be read");
      },
    });
    await expect(call("dev_logs", {}, off)).resolves.toEqual({
      running: false,
      lines: [],
      truncated: false,
    });
  });

  it("redacts credentials the dev server printed, including a multi-line key block", async () => {
    const log = new TerminalLog();
    log.append("//registry.npmjs.org/:_authToken=npm_live_secret_value\r\n");
    log.append(
      "-----BEGIN RSA PRIVATE KEY-----\r\nMIIEsecretmaterial\r\n-----END RSA PRIVATE KEY-----\r\n",
    );
    const result = (await call("dev_logs", {}, access(log))) as { lines: string[] };
    const text = result.lines.join("\n");
    expect(text).not.toContain("npm_live_secret_value");
    expect(text).not.toContain("MIIEsecretmaterial");
    expect(text).toContain("[redacted]");
  });

  it("caps the tail and refuses an out-of-range line count", async () => {
    const log = new TerminalLog();
    log.append(Array.from({ length: 300 }, (_, i) => "line-" + (i + 1)).join("\n") + "\n");
    const tail = (await call("dev_logs", { lines: 200 }, access(log))) as {
      lines: string[];
      truncated: boolean;
    };
    expect(tail.lines).toHaveLength(200);
    expect(tail.truncated).toBe(true);
    expect((await refusal(call("dev_logs", { lines: 201 }, access(log)))).message).toContain(
      "lines must be an integer between 1 and 200",
    );
    expect((await refusal(call("dev_logs", { lines: 0 }, access(log)))).message).toContain(
      "lines must be an integer between 1 and 200",
    );
    expect((await refusal(call("dev_logs", { lines: "10" }, access(log)))).message).toContain(
      "lines must be an integer between 1 and 200",
    );
  });
});
