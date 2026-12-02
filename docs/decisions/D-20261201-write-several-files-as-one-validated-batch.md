# D-20261201-write-several-files-as-one-validated-batch — Write several files as one validated batch
**Status:** accepted (2026-12-01)

**Context.** D-181 gave the assistant incremental writes: `write_file`/`delete_file` each build a
one-file patch, validate it against the overlay, and write it. That is the right unit for a
single-file edit and the wrong one for a coherent change. In the 0.1.12 re-test the "bollette"
app took 26 model calls for 19 files, and the deeper cost is not the count: a route plus its
`dbTables`, the i18n key it uses and the component that calls it only make sense together, yet
each write is validated alone. Write order starts to matter, a refusal in the middle leaves a
tree the model must repair before continuing, and one logical change pays N validator passes.
The engine already validated a patch **set** (`validatePatchesWithHost`) and applied a list
(`applyPatch`); the tool surface did not expose it.

**Decision.** A third write tool, `write_files({ files: [{ path, content } | { path, delete: true }] })`,
writes up to 25 files as ONE atomic change (`ide/src/ai/ptc/write-tools.ts`,
`ide/src/ai/chat-write-batch.ts`):

- **One validator pass.** The whole set is validated with a single `validatePatchesWithHost`
  call over the turn's overlay plus the batch, so files in the same batch see each other: a route
  may reference the i18n key the batch adds. Findings come back grouped per path — every input
  path appears once with its own errors/warnings, and a finding about a path outside the set
  (a cross-file rule naming the file that must change) stays at the top level.
- **All-or-nothing.** Any finding rejects the batch and nothing is written; a destructive entry
  (rule 15) or a declared non-standard capability (D-226) holds the WHOLE batch for its existing
  card and writes nothing while it is open; an analyzer outage marks the turn's outage. A VFS
  failure part-way rolls back the files this call already wrote from **its own before-images**
  (`chat-write-persist.ts`): a created file is removed, an updated or deleted one is restored —
  not `git restore`, which would also undo the turn's earlier writes.
- **One journal record, one gate.** A batch is journaled as ONE `ChatTurnWrite` whose `files`
  carry the per-path detail, so Undo is one action and the git-changes footer still lists every
  file. The clean-tree gate runs once, before the batch.
- **The same delete semantics.** A `delete: true` entry is `delete_file` for that path, including
  the destructive flag; a delete-only batch behaves exactly like the per-file call.
- `write_file`/`delete_file` remain, and are implemented as a batch of one (`chat-write-single.ts`
  maps the batch outcome back to their shape), so the three tools share one code path and cannot
  drift. The prompt (`prompt-write.ts`) teaches one `write_files` call for a coherent multi-file
  change, its one-pass/all-or-nothing rule, and that a destructive batch pauses as a whole.

**Rejected.** *Do nothing, loop `write_file`:* N validations, N journal entries and a
half-applied tree on failure — the problem this solves. *A loop inside one PTC program:* the
program already can, and it still pays N validator passes and N journal entries. *Validate only
at the end of the batch:* a batch could commit an invariant violation; the validator is why
writes are safe at all (invariant 9). *Rolling back with `safety.restore`:* it restores from HEAD,
which would revert every earlier write of the turn instead of the batch's. *Bytes-per-batch cap:*
the per-file cap plus the 25-file bound already bound one call; a second cap would only make the
refusal less predictable.

**Consequences.** A multi-file change is one call, one pass and one Undo. The model still reasons
about intermediate valid states only when it chooses to split a change; a batch either lands
whole or not at all. A destructive batch asks once, listing every file it would write.

**Verification.** `chat-writes-batch.test.ts` (one analyze call for five files, a fault on the
third leaving apply/journal/bridge untouched, a partial kernel apply rolled back, the destructive
batch paused with its paths and applied whole, a mixed write+delete batch, a delete-only batch,
Undo as one restore), `ptc/write-tools.test.ts` (arguments, caps, duplicate paths, content+delete),
`prompt.test.ts` (the batching section), `chat-writes.test.ts`/`chat-writes-surface.test.ts` and
`ChatGitChangesView.test.tsx` (the one-record journal still rendering every file); `pnpm lint`,
`pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm ide:smoke`, `pnpm ide:smoke:multitab` green.
