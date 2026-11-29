// The typecheck facade the AI tools call (D-230, issue #257).
//
// Trust boundary: the model can run exactly ONE program with a FIXED argument list. It cannot
// name a binary, pass flags, run a project script or reach the network — the command and its
// arguments are built here, never accepted from the caller. The compiler is the kernel's pinned
// WebAssembly build of TypeScript 7 ("tsc", materialized on first use), not the project's
// node_modules/typescript: a generated project pins TypeScript 7, whose npm package execs a
// native platform binary the VM cannot run, so the project-local binary would fail every time
// with "not found". The compiler ships with the IDE, which is also what keeps the check bounded:
// it is a known artifact, not project state the model can influence.
//
// A failure is DATA, never an exception the caller has to catch: a timeout, a missing tsconfig
// and a failed launch all come back as available:false with a reason, so the model can tell the
// user instead of claiming the code type-checks.

import type { KernelMessage } from "@/vv/kernel";

import { redactSecrets } from "./ptc/policy";
import { PtcToolError, type PtcJson } from "./ptc/protocol";
import { parseTscDiagnostics, type TscDiagnostic } from "./tsc-diagnostics";

/** The kernel transport slice this seam needs (the controller's bridge). */
export interface TypecheckBridge {
  request(type: string, extra?: Record<string, unknown>): Promise<KernelMessage>;
  post(type: string, extra?: Record<string, unknown>): void;
  on(type: string, handler: (m: KernelMessage) => void): () => void;
}

export interface TypecheckAccess {
  /** Run the compiler over the open project; never throws for a compiler failure. */
  run(options?: { signal?: AbortSignal }): Promise<PtcJson>;
}

/** The whole run's budget: the program's own wall clock is 30 s, so the check must fit inside it. */
export const TYPECHECK_TIMEOUT_MS = 20_000;
/** The program and its arguments. Nothing below is caller-controlled. */
const COMPILER = "tsc";
const COMPILER_ARGS = ["--noEmit", "-p", "tsconfig.json"] as const;
/** Compiler output kept for the failure report (a config error prints no diagnostic line). */
const OUTPUT_CHARS = 4_000;

let sequence = 0;

function unavailable(reason: string, durationMs = 0): PtcJson {
  return { available: false, reason, durationMs };
}

function diagnosticsJson(errors: readonly TscDiagnostic[]): PtcJson[] {
  return errors.map((error) => ({
    file: error.file,
    code: error.code,
    message: error.message,
    ...(error.line === undefined ? {} : { line: error.line }),
    ...(error.column === undefined ? {} : { column: error.column }),
  }));
}

/** A probe failure is "absent": the tool then reports it as data instead of spawning blind. */
async function exists(bridge: TypecheckBridge, path: string): Promise<boolean> {
  try {
    const message = await bridge.request("vv-stat", { path });
    return message.exists === true;
  } catch {
    return false;
  }
}

/**
 * One compiler run. The listeners are per-execId, so a concurrent program's run (or a previous
 * one) can never resolve this promise; the timeout and the abort both kill the child.
 */
function compile(
  bridge: TypecheckBridge,
  root: string,
  signal: AbortSignal | undefined,
): Promise<PtcJson> {
  return new Promise<PtcJson>((resolve, reject) => {
    const execId = "typecheck-" + ++sequence;
    const startedAt = Date.now();
    let output = "";
    let settled = false;
    let offOut: () => void = () => {};
    let offExit: () => void = () => {};
    const stop = (): void => {
      settled = true;
      clearTimeout(timer);
      offOut();
      offExit();
      signal?.removeEventListener("abort", onAbort);
    };
    const finish = (value: PtcJson): void => {
      if (settled) return;
      stop();
      resolve(value);
    };
    const fail = (error: Error): void => {
      if (settled) return;
      stop();
      reject(error);
    };
    const onAbort = (): void => {
      bridge.post("proc-kill", { execId });
      fail(new PtcToolError("abort", "the typecheck was aborted"));
    };
    const timer = setTimeout(() => {
      bridge.post("proc-kill", { execId });
      const reason =
        "the typecheck did not finish within " +
        TYPECHECK_TIMEOUT_MS / 1000 +
        " s: the code is unchecked";
      finish(unavailable(reason, Date.now() - startedAt));
    }, TYPECHECK_TIMEOUT_MS);
    if (signal?.aborted === true) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    offOut = bridge.on("proc-out", (message) => {
      if (message.execId !== execId || typeof message.chunk !== "string") return;
      output = (output + message.chunk).slice(-OUTPUT_CHARS);
    });
    offExit = bridge.on("proc-exit", (message) => {
      if (message.execId !== execId) return;
      const durationMs = Date.now() - startedAt;
      const parsed = parseTscDiagnostics(output, { root });
      if (parsed.errors.length > 0) {
        finish({
          ok: false,
          errors: diagnosticsJson(parsed.errors),
          truncated: parsed.truncated,
          durationMs,
        });
        return;
      }
      if (Number(message.code) === 0) {
        finish({ ok: true, errors: [], truncated: false, durationMs });
        return;
      }
      // Non-zero exit without a diagnostic: the launch or the config failed, and the output
      // is the only evidence the model can act on.
      const detail = typeof message.error === "string" ? message.error : output;
      finish(unavailable(redactSecrets(detail).trim() || "tsc exited with no output", durationMs));
    });
    bridge.post("proc-spawn", { execId, command: COMPILER, args: [...COMPILER_ARGS], cwd: root });
  });
}

export function createTypecheckAccess(deps: {
  bridge: TypecheckBridge;
  /** The open project's absolute VFS root, read at call time (a tab can switch projects). */
  root(): string | null;
}): TypecheckAccess {
  return {
    async run(options = {}) {
      const root = deps.root();
      if (root === null) return unavailable("no project is open: a typecheck needs one");
      if (!(await exists(deps.bridge, root + "/tsconfig.json"))) {
        return unavailable(
          "the project has no tsconfig.json, so there is nothing to typecheck: say so instead " +
            "of claiming the code compiles",
        );
      }
      return compile(deps.bridge, root, options.signal);
    },
  };
}
