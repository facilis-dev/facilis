# D-236 — The dev log reads the tail the run terminal already renders
**Status:** accepted (2026-11-30)

The dev server's own output is what explains a boot that never painted: install errors, Vite
compile errors, Nitro plugin errors, failed HMR reloads. `preview_console`/`preview_network`
read the browser, so a dead preview carried no cause and the assistant's only move was to ask
the user to press Run (issue #258, seen during the 0.1.12 verification). D-231 made the first
preview call start the app, which removed the round trip for the happy path but not for the
failure: the cause still lived only in the terminal tab the user saw.

**Decision.**

- `TerminalSession` keeps a bounded ring of the chunks it renders (`ide/src/vv/terminal-log.ts`):
  every `term-out` chunk is written to the xterm and appended to the same tab's ring, so there is
  one pipe and one truth. The ring keeps 400 lines / 64 KB, strips ANSI as lines complete (CSI,
  OSC and orphan control characters), folds a carriage-return rewrite to the line the terminal
  ends up showing, and drops trailing blank rows.
- The tool reads only a project's run shell: the newest tab whose explicit `run` command and
  `cwd` match the open project's root. It survives the process exit — the tab is what explains a
  failed install — and disappears with the tab (a stop or a close), which is exactly the point
  at which the user already saw the reason.
- `dev_logs({ lines? })` is a new read-only family (`ide/src/ai/ptc/dev-log-tools.ts`) behind
  `DevLogAccess` (`ide/src/ai/dev-log-access.ts`): it caps at 200 lines / 32 KB, redacts the same
  secret patterns as every other read, and answers `{ running, lines, truncated }`. `running` is
  the run terminal's liveness; no project, no kernel or no run answers `{ running: false, lines: [] }`
  as data, never an exception.
- The seam is wired in `chat-host.ts`, not the controller: the controller is at its file-length
  ratchet (D-231's precedent), and the terminal session already owns the bytes. The family is
  advertised only when the host carries the seam, like every other optional family.
- The prompt teaches the order (`prompt-dev-log.ts`): `preview_state` not running → `dev_logs` →
  propose the fix → `preview_state` again; asking the user to Run is the last step, for a cause
  outside the project. There is no restart or kill from the model — Run stays the user's.

**Rejected.** *A second capture pipe* (a kernel log stream or a separate dev-server reader): two
paths can disagree and the view would stop being truthful. *Reading xterm's own scrollback*: its
size is a view setting, it wraps at the current column width, and a headless test could not prove
a compile error reaches the tool. *Growing `IdeController`*: a method there would break the
ratchet for a seam the terminal session can serve. *A general `exec`/log tool*: out of scope and
a much wider trust boundary. *Injecting the tail into the context automatically*: the model pays
for a log it does not need on every turn; the tool call is cheap and explicit.

**Consequences.** A failed boot is diagnosed from the server's own words. A user who stops or
closes a run tab takes the log with it, which matches what they saw. The log is read-only: the
model can explain a dead server but not restart it.

**Verification.** `terminal-log.test.ts` (chunk-split lines, CRLF, ANSI/OSC, progress rewrites,
line and character caps, the pathological single line), `terminal-session.test.ts` (the run tab
for its root, an exit keeps the tail, the newest run wins, the console's narration is not the dev
log), `dev-log-tools.test.ts` (advertised only with the seam, a Vite import-analysis error on the
next call, a dead server, a down kernel as data, redaction, caps and refusals), `prompt.test.ts`
(the section only when `dev_logs` is registered); `pnpm lint`, `pnpm typecheck`, `pnpm test`,
`pnpm build` green.
