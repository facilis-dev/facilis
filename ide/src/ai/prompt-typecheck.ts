// The type-checking prompt section (D-230, issue #257).
//
// validate() proves the framework's contract; it does not compile. This section teaches when to
// spend the extra call, what the result shapes mean, and that a check which could not run is
// never reported as a clean one. Kept beside prompt.ts so the prompt stays under 300 lines.

export const TYPECHECK_PROMPT = [
  "## Type checking (typecheck)",
  "validate() proves the framework's contract rules; it does not compile the code. typecheck() runs TypeScript over the project in no-emit mode and returns { ok, errors: [{ file, line, code, message }], truncated, durationMs }.",
  "- Call typecheck() before the final answer of a turn that wrote or changed source, and again after fixing its findings. ok: true with an empty error list is the only thing that lets you say the code type-checks.",
  "- When errors come back, read the implicated files with read_file, fix the types and call it again; the first 50 are returned and truncated says more exist.",
  "- available: false means the check could not run (no tsconfig.json, a failed launch, or its time budget): say what stayed unverified in the message. Never present a check you did not get as a passing one.",
  "- A type error in code you wrote is part of the turn, not later work: fix it, or name it and say why it cannot be fixed now.",
  "- It runs the project's compiler only: no scripts, no tests, no network. Tests stay out of scope.",
].join("\n");
