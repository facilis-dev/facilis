# D-231 — A preview call starts the app when nobody ever started it
**Status:** accepted (2026-11-29)

D-111 made "the app is not running" a data value (`available: false`) so the model could ask the
user to Run it and retry. In practice that turned every verification into a user round trip: the
assistant could not check its own work, so a turn either asked for Run or skipped verification and
guessed (issue #265, seen in the 0.1.12 re-tests). The dead end was not the missing preview — it
was that nobody had decided *not* to run the app.

**Decision.**

- `PreviewAccess.ensureRunning()` (`ide/src/ai/preview-access.ts`) sits in front of every preview
  handler: when the preview is mounted it returns `null` and the handler runs as before, otherwise
  it returns the refusal as data and the handler does not run. Arguments are validated first, so a
  bad selector never boots a dev server.
- The start is Run's own path, not a second one: `IdeController.runProject` — the D-198 framework
  gate, the phone run consent, the `install && dev` terminal and `pointPreview`. The call then
  waits for the preview to answer (`PREVIEW_START_TIMEOUT_MS`, the preview proxy's own 15 s wait
  from D-227, which also leaves room inside a program's 30 s budget).
- The status is derived from what the IDE already narrates, not from new bookkeeping
  (`ide/src/vv/dev-server-status.ts`, a pure function): a preview tab bound to a port means the app
  served in this tab earlier (the panel keeps the tab until the next Run), `runPhase` means Run is
  between install and the first paint, `runFailed` means the attempt died before a port, and a
  parked Run prompt (`framework-gate` or `consent`) is supplied by the host. The controller stays
  untouched — it is at its file-length ratchet — and there is no second copy of its state to drift.
- Outcomes are data: the preview (a normal tool result); `phase: "failed"` with the concrete cause
  (gate decision pending, consent pending, a run that died, no dev command) so the model can fix
  it or ask; `phase: "stopped"` when the app served and is not running now — a server the user
  stopped or that crashed is never restarted behind their back, and the model is told to ask.
- One Run per tab: `ensureRunning` asks for Run at most once per tab and concurrent calls share the
  in-flight attempt, so a second program of the same turn cannot boot a second dev server. A start
  that never answers is reported as "still starting" (the install may still be running) and the
  next call waits instead of starting again.

**Rejected.** *A tracker in the controller* (start/stop/exit notes): a second copy of state the
snapshot already carries, and it grows a file that is exactly at its ratchet. *Restarting anything
that is not running*: it would undo a deliberate Stop and make the preview panel's Stop button a
suggestion. *A second start path in the AI layer*: the framework gate and the consent prompt are
contracts of Run, and skipping them would boot a project this build refuses to boot. *Telling the
model to call Run and retry*: it has no Run tool, and adding one duplicates Run. *Returning the log
tail here*: that is #258; the cause is already data, the tail will join it there.

**Consequences.** A verification loop no longer needs the user's mouse: the first preview call of
a tab boots the app when nobody ever did. A stopped or crashed server stays down and the model
says so. The status is inferred from the panel's port mirror, so a project whose preview tab was
closed with its folder counts as never started once it is reopened.

**Verification.** `dev-server-status.test.ts` (never started, starting, stopped, failed, both
parked prompts), `preview-start.test.ts` (start-and-wait, concurrent calls sharing one start,
waiting on a Run in flight, failure as data, still-starting budget, stopped never restarted, one
Run per tab, no project), `preview-tools.test.ts` (every handler gated, refusal as data, arguments
validated before the start); `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` green.
