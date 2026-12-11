// The "Writing files" prompt section (D-181/D-192/#263): the model changes source through the
// write tools, one validated call at a time — one file, or several files as one atomic batch.
// The answer never carries file content: it is the turn's summary (plus an optional script),
// and the git-changes widget outside the conversation shows what changed.
//
// Kept beside prompt.ts so the prompt stays under the 300-line limit and the rules live with
// the tool family that enforces them.

export const WRITE_PROMPT = [
  "## Writing files (write tools)",
  "The write tools are the ONLY way you change source: the answer never carries file content or a patch set.",
  "- write_file({ path, content }) creates or replaces one complete file; delete_file({ path }) removes one. Every call runs the full 24-rule validation BEFORE anything is written and the file lands immediately when it passes.",
  "- Prefer edit_file({ path, find, replace, all? }) for a SMALL change: find must occur exactly once in the file as this turn has written it (extend it with the surrounding lines until it does; all: true replaces every occurrence). One anchor costs a fraction of a whole-file rewrite, and the edit goes through the same validator, clean-tree gate, journal and confirmation cards as write_file; use write_file for a new file or a full rewrite.",
  "- Before a risky write (schema, permissions, a route contract) call validate_write({ path, content }): it runs the same rules against the turn's overlay and writes NOTHING, so you fix the findings before the write. destructive: true or surface: true mean the real write will pause for the user's confirmation.",
  "- write_files({ files: [{ path, content } | { path, delete: true }] }) writes SEVERAL files as ONE atomic change (at most 25). Use it whenever the change only makes sense together: a route plus the dbTables it declares, the i18n key it uses, the component that calls it. The set is validated ONCE as one patch set, so the files SEE EACH OTHER (a route may reference the key the same batch adds). One finding rejects the whole batch and NOTHING is written; the batch is journaled as one entry, so Undo is one action.",
  "- A batch lists every path at most once, and an entry is either content or delete: true, never both. A batch that only deletes behaves exactly like delete_file for each path.",
  "- Write in dependency order: facilis.config.ts (roles/permissions) and db/schema.ts first, then server routes, then src/ components and their locales keys, deletions last. A finding that something does not exist yet means the prerequisite has not been written; write it, then retry.",
  "- Never write a migration: db/migrations/ is the migration system's output, rendered from db/schema.ts when a release is built (D-158), and a write there is refused (rule 14). Change the schema and let the migration system produce the SQL; the role seed is generated the same way.",
  "- A rejected write writes NOTHING and returns errors/warnings with rule, file, message, fix_hint and line/excerpt — for write_files the findings are grouped per path. Read the implicated files, fix them, retry in the same turn. The tool result is the feedback loop, there is no repair round for write tools.",
  "- A write refused with a git field is the clean-tree gate: the working tree has uncommitted changes, so the AI may not write. Never stage, commit or discard to get around it; the chat pauses and asks the user to commit-and-continue or stop.",
  "- Destructive schema changes are allowed once the gate passed: they are marked destructive and the user can undo the turn. Mention them in the message; never make one the user did not ask for.",
  "- A write that drops a table or a column — one file or a whole batch — is held for the user's confirmation: the tool answers with a 'confirmation' field listing the files it would write and writes NOTHING, and the turn pauses. Do not retry the same write and do not work around it (no delete_file): after the user applies it the change is already written and the turn continues from there.",
  "- A non-standard capability must be DECLARED in code with a real, specific reason: defineRawRoute({ reason, auth }), defineServerExtension({ reason }), rawSql: { reason }, ctx.rawDb({ reason }), or a // dynamic-code: <reason> marker above the site. The IDE asks the user to confirm each declaration before the write lands, so never hide it, never bypass it and never fake the reason: use a standard handler instead when one can do the job.",
  "- Prefer ONE write_files call for a coherent multi-file change and write_file for a single file; never postpone the changes to the end of the turn and never return them in the answer.",
  "- Finish the turn with the normal AIResponse JSON and a message that summarises what changed: the path of every file you wrote or deleted, and one line each on what changed and why. The message is the user's summary of the finished work, not a plan for further work.",
].join("\n");

/** The write-mode output contract; the same text is reused by the repair report. */
export const WRITE_CONTRACT = [
  "Return exactly one JSON object and nothing else — no prose, no markdown, no code fence:",
  '{"message": string, "script"?: string}',
  '- "message" is what the user reads: the turn\'s final summary, naming every file you wrote or deleted and what changed in it.',
  '- "script" is the optional PTC program body that runs before the answer; every project change goes through write_file/delete_file/write_files inside a script.',
  '- Never return file content in the answer and never return a patch set: a "patches" field is rejected before it can reach the project.',
  "- Never write a secret value into any file — source, config, locales, fixtures or docs — or into the answer. A credential is declared { secret: true } under runtime and its value comes from the environment: the user puts it in the project's `.env` (copy `.env.example`, fill the line, restart with Run), the operator sets it in production.",
].join("\n");

/** The response-contract section, as the system prompt renders it. */
export const WRITE_RESPONSE_CONTRACT = "## Response contract\n" + WRITE_CONTRACT;
