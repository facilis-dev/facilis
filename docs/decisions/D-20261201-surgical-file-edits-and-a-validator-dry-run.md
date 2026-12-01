# D-20261201-surgical-file-edits-and-a-validator-dry-run — Surgical file edits and a validator dry run
**Status:** accepted (2026-12-01)

The assistant could only replace a file whole (D-181): `write_file({ path, content })` and
`delete_file({ path })`, with the 200,000-character cap applying to the full content. Every
follow-up change — one i18n key, one column, one label — therefore re-emitted the whole file,
which costs tokens proportional to file size and asks the model to reproduce every unchanged
line faithfully; a dropped line is silent corruption, not a refused write. The second gap was
symmetry with the write path: the only way to learn that a write would be refused was to attempt
it, so an unsure model spent a repair round on a write that never landed (issue #262).

**Decision.**

- `edit_file({ path, find, replace, all? })` is a **surgical edit** on the same write engine, not
  a second write path. The engine reads the file as THIS turn sees it (the overlay first, then the
  disk), requires `find` to occur **exactly once**, and hands the **merged whole file** to the same
  commit that `write_file` uses: the §9.3 validator against the overlay, the clean-tree gate
  (D-181), the journal and Undo, and the D-193/D-226 confirmation cards. Consent is unchanged:
  an edit that drops a table or declares a non-standard capability pauses exactly like a write.
- The exact-once rule is the point, not a convenience: zero matches returns `edit-find-not-found`
  with the file's line count and up to three **candidate lines** scored by shared identifiers, and
  more than one match returns `edit-find-ambiguous` with the count. `all: true` is the explicit
  replace-all; there is no first-match and no fuzzy matching, because both silently edit code the
  model did not read. The helpers are pure (`ide/src/ai/find-replace.ts`) so the wording and the
  candidates are unit-tested without the engine.
- `validate_write({ path, content })` is the **dry run**: the same `validatePatchesWithHost` call
  the write path makes, against the same overlay, returning `{ ok, errors, warnings, destructive,
  surface }` and stopping there. It writes nothing, journals nothing, consumes no checkpoint (the
  first real write still gates) and sets no outage flag — a read-only check must not end a turn.
- Both tools obey `isSafeProjectPath` and `MAX_WRITE_CHARS` through one shared guard
  (`ide/src/ai/chat-write-guards.ts`), so the edit and the dry run refuse exactly like the write.
  A malformed call (empty `find`, non-boolean `all`) is a `capability` error, not a finding.
- The family is advertised with the write tools and only when the engine exists; the prompt
  (`ide/src/ai/prompt-write.ts`) teaches "prefer `edit_file` for a small change" and "dry-run
  before a risky write", including that `destructive: true`/`surface: true` means the real write
  will pause for confirmation.

**Rejected.** *A unified-diff patch from the model*: a diff parser is a new failure surface, and
the model's anchor text is already exactly `find` with a simpler contract. *A general `exec`/sed
tool*: arbitrary command execution, rejected for the same reason as in #257. *Fuzzy matching of
`find`*: a false positive corrupts code silently, which is the failure this tool exists to
prevent. *A separate "patch" write mode*: it would duplicate the validator, the gate, the journal
and both confirmation cards, and Undo would have two paths. *Letting the dry run mark the
validator outage*: it would end the turn on a read-only check; the write that follows is the
honest place for that decision.

**Consequences.** A small change costs one anchor instead of the whole file, and the merged
content is byte-identical to what `write_file` would have written, so nothing downstream
(diff counts, journal, Undo, schema approvals) changes. The model can prove three files before
committing them. Two tools are added to the AI surface (SPEC §9), and `ChatWrites` grows
`editFile`/`validateWrite`; the router, the prompt and the tests are the only other surfaces.

**Verification.** `find-replace.test.ts` (non-overlapping counts, replace once/all, line count,
ranked and capped candidates), `chat-writes.test.ts` (the merged write is journaled and Undo
restores it, the overlay is the anchor, missing/not-found/ambiguous refusals name the count and
the candidates, `all: true`, the path and cap guards, a destructive edit pauses and applies once
confirmed, an edit while a card is open is refused, the dry run returns the refused write's
findings without writing/journaling/gating, and the analyzer outage stays out of the turn state),
`chat-writes-surface.test.ts` (an edit that re-declares a capability pauses like `write_file`,
and no path bypasses the card), `write-tools.test.ts` (delegation, optional `all`, malformed
arguments), `prompt-write.test.ts` (the two prompt rules).
