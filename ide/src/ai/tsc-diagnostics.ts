// The compiler output the typecheck tool reads (D-230, issue #257).
//
// tsc reports one diagnostic per line in one of two shapes: the plain
// `file(line,col): error TSxxxx: message` the IDE's spawn channel gets, and the coloured
// `file:line:col - error TSxxxx: message` form when a project's config turns `pretty` on.
// The pretty form interleaves the source excerpt under each diagnostic, which matches neither
// shape, so a line-oriented parse is enough for both. Diagnostics are data the model acts on:
// every message is secret-redacted here, once, before it can reach the provider.

import { redactSecrets } from "./ptc/policy";

/** One compiler diagnostic, in the shape the model reads. */
export interface TscDiagnostic {
  /** Project-relative when the compiler printed a path under the project root. */
  readonly file: string;
  readonly line?: number;
  readonly column?: number;
  /** `TS` plus the numeric code, e.g. `TS2304`. */
  readonly code: string;
  readonly message: string;
}

export interface ParsedDiagnostics {
  readonly errors: TscDiagnostic[];
  /** The compiler printed more diagnostics than the cap. */
  readonly truncated: boolean;
}

/** The cap keeps one broken project from flooding the program's result (and the turn). */
export const MAX_DIAGNOSTICS = 50;

const PLAIN_DIAGNOSTIC = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;
const PRETTY_DIAGNOSTIC = /^(.+?):(\d+):(\d+) - error (TS\d+): (.*)$/;
/** A config-level finding ("error TS5083: Cannot read file ...") carries no location. */
const LOCATIONLESS_DIAGNOSTIC = /^error (TS\d+): (.*)$/;

/** Absolute compiler paths are cut to project-relative ones: the model reads project paths. */
function projectPath(file: string, root: string | undefined): string {
  const normalized = file.replace(/\\/g, "/");
  if (root !== undefined) {
    const base = root.replace(/\/+$/, "") + "/";
    if (normalized.startsWith(base)) return normalized.slice(base.length);
  }
  return normalized.replace(/^\.\//, "");
}

function message(text: string): string {
  return redactSecrets(text.trim());
}

/**
 * Parse the diagnostics out of one compiler run. An empty list means the output carried none:
 * the caller reports the redacted output instead of pretending the project is clean.
 */
export function parseTscDiagnostics(
  output: string,
  options: { root?: string; limit?: number } = {},
): ParsedDiagnostics {
  const limit = options.limit ?? MAX_DIAGNOSTICS;
  const errors: TscDiagnostic[] = [];
  let truncated = false;
  for (const raw of output.split("\n")) {
    const line = raw.trimEnd();
    if (line.length === 0) continue;
    const located = PLAIN_DIAGNOSTIC.exec(line) ?? PRETTY_DIAGNOSTIC.exec(line);
    if (located !== null) {
      if (errors.length >= limit) {
        truncated = true;
        continue;
      }
      errors.push({
        file: projectPath(located[1] ?? "", options.root),
        line: Number(located[2]),
        column: Number(located[3]),
        code: located[4] ?? "TS",
        message: message(located[5] ?? ""),
      });
      continue;
    }
    const locationless = LOCATIONLESS_DIAGNOSTIC.exec(line);
    if (locationless !== null) {
      if (errors.length >= limit) {
        truncated = true;
        continue;
      }
      errors.push({
        file: "(project)",
        code: locationless[1] ?? "TS",
        message: message(locationless[2] ?? ""),
      });
    }
  }
  return { errors, truncated };
}
