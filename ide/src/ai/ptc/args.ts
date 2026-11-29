// Argument validation shared by the PTC tool handlers (D-101).
//
// A program's arguments are untrusted JSON, so every handler goes through the same three checks
// and the same refusal type; the router prefixes the tool name and signature. Split out of
// tools.ts, which is at the 300-line limit.

import { PtcToolError } from "./protocol";

export type Args = Record<string, unknown>;

export function refuse(message: string): never {
  throw new PtcToolError("capability", message);
}

export function argsOf(value: unknown): Args {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    refuse("arguments must be one JSON object, e.g. tools.read_file({ path: 'db/schema.ts' })");
  }
  return value as Args;
}

export function optionalString(args: Args, key: string, maxChars: number): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length === 0 || value.length > maxChars) {
    refuse(key + " must be a non-empty string of at most " + maxChars + " characters");
  }
  return value;
}

export function optionalInteger(
  args: Args,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    refuse(key + " must be an integer between " + min + " and " + max);
  }
  return value;
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new PtcToolError("abort", "the tool call was aborted");
}
