# D-230 — The assistant checks types with the IDE's pinned compiler, in no-emit mode
**Status:** accepted (2026-11-29)

**Context.** The assistant could prove structure but not compilation: the 0.1.12 owner trial
("bollette", issue #257) wrote 19 files across 26 model calls, four of them ended in
`Run failed (exception)`, and no step checked the TypeScript at all. `validate` and the write
tools enforce the §9.3 contract rules; they say nothing about whether the code compiles, so
"validate passed" reads as "it works" without being true. The user then meets the first type
error in the editor or the dev server, after the turn is over.

**Decision.**

1. **One new read-only tool, `typecheck()`, no arguments.** It runs TypeScript in no-emit mode
   over the open project and returns `{ ok, errors: [{ file, line, column?, code, message }],
   truncated, durationMs }`: at most the first 50 diagnostics, project-relative paths, messages
   redacted with the same secret rules as `read_file` (docs/PTC.md §10). `available: false` plus a
   `reason` is the failure shape (no project, no `tsconfig.json`, launch failure, time budget), so
   a check that did not run can never be read as a clean one.
2. **The trust boundary is the IDE's own compiler, not project state.** The tool spawns one fixed
   program — `tsc --noEmit -p tsconfig.json`, cwd the project root — over the kernel's generic
   spawn channel (the framework-gate/prerender precedent, D-079/D-202). The model cannot name a
   binary, pass flags, run a project script or reach the network; there is no `exec`/shell tool
   and no user-script surface. This is the A1 option of the issue; A2 (automatic post-turn
   diagnostics injected into the next turn) is not needed to close the failure mode and would
   spend a compiler run on turns that wrote nothing.
3. **Why not `node_modules/.bin/tsc`.** A generated project pins TypeScript 7 (the workspace
   catalog's `typescript` entry is 7.0.2), whose npm package is a shim that `exec`s a native
   platform binary; the VM runs JavaScript and WebAssembly only, so the project-local binary
   cannot execute — it is the reason the kernel ships the same compiler as Wasm (`tsc`/`tsgo`, a
   lazily materialized heavy tool). The tool therefore uses that pinned artifact, which is also
   the better boundary: the compiler is something the IDE ships, not something the model can
   influence through the project.
4. **Bounded, and a failure is data.** The run is capped at 20 s (the PTC program wall is 30 s, so
   the check fits inside one program); on expiry or on an abort the child is killed with
   `proc-kill` and the caller gets `available: false` (timeout) or a typed `abort` failure. A
   non-zero exit with no parseable diagnostic returns the redacted output instead of an empty
   error list. Nothing here throws into the chat, so the dev server keeps running.
5. **The prompt teaches the call.** `prompt-typecheck.ts` is emitted only when the tool is
   advertised (the same seam-based rule as the preview/graph/git/web families): call it before the
   final answer of a turn that wrote source, fix what it reports before answering, and never
   present an unrun check as a passing one. Tests stay out of scope: running project scripts is a
   larger trust step than invoking a known compiler.

**Consequences.** The tool joins the PTC registry (`ide/src/ai/ptc/tool-specs.ts`) and exists only
when the host provides the seam (the IDE does; a headless host without a kernel does not). The
diagnostics parser and the access seam are unit-tested over a fake bridge, so the spawn contract,
the cap, the timeout kill and the abort kill are covered without a browser. The family handlers
now receive an optional `{ signal }` from the router: that is what lets a stopped program stop the
compiler instead of leaving it running. `docs/PTC.md` §6 and SPEC §9.5 record the tool; the
validator and the write path are unchanged, so invariant 9 still governs every write.

**Rejected.** A general `exec`/shell tool (arbitrary commands, network, secrets — rejected in the
issue too); expanding the validator with type rules (duplicates the compiler, worse); running the
project's test script (a larger trust step, and slower than the turn's budget); a per-tool
transcript row (the trace already records the call and its bytes; a special case in the runner
would couple the transport to one tool).
