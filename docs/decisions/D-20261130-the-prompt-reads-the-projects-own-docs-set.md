# D-20261130-the-prompt-reads-the-projects-own-docs-set — The prompt reads the project's own docs set
**Status:** accepted (2026-11-30)

D-235 gave the two full-stack templates `docs/ARCHITECTURE.md`, `docs/AUTH.md` and
`docs/DECISIONS.md`, and recorded that reading them back into the prompt was issue #259. The
assistant could not see them: the context carried the file list, the open file,
`facilis.config.ts`, `AGENTS.md` and `DESIGN.md` (`ide/src/ai/prompt.ts`), so every new turn
re-derived the architecture from the source and could contradict a decision an earlier turn
had already recorded — the 0.1.12 runs re-explored the project at every turn and never opened
`docs/`.

**Decision.**

- The context gains the docs set, in this order: `docs/ARCHITECTURE.md`, `docs/AUTH.md`,
  `docs/DECISIONS.md` (`ide/src/ai/prompt-docs.ts`). `buildChatContext` reads each file
  best-effort and keeps only the non-empty ones, so a static template — which ships none — gets
  no section and no scaffolding text.
- The section is `## Project docs`, after `## Project design (DESIGN.md)` and before
  `## Project context`. Each file is path-labelled (`### <path>`) and capped at 2 000 characters,
  the `DESIGN.md` cap, with the existing `capped()` helper; the set shares one 4 000-character
  budget, so ARCHITECTURE and AUTH fit and the decision log takes what is left. A long log can
  never crowd out the code or the manifest.
- The section is normative for the AI: "these are this project's own decisions: follow them,
  and update the file in the same turn when your change makes it stale." That restates D-235
  point 5 where the model will read it; the docs do not outrank the framework rules, the JSON
  response contract or the security invariants, exactly like `AGENTS.md` and `DESIGN.md`.
- No other context field changes: the files are project data that follows the same
  read-fresh-every-turn rule as `AGENTS.md` and `DESIGN.md`, not a cached or IDE-owned store.

**Rejected.** *A single `docs/PROJECT.md`*: it loses the structure D-235 ships and makes the
model read everything to find the auth surface. *`read_file` on demand*: these are exactly the
files the model must not ignore, so they cannot depend on it remembering to ask. *Only
`DESIGN.md` (the status quo)*: style continuity without architecture continuity. *An unbounded
read of `docs/`*: a decision log grows without limit and would displace the code the turn is
about. *Filtering by name* (e.g. only files linked from `README.md`): the prompt would then
change with an unrelated README edit, and the three files are the contract D-235 defined.

**Consequences.** A turn starts from the project's recorded decisions instead of re-deriving
them, and a change that makes a doc stale is asked to update it in the same turn. A project
created before D-235 has no `docs/`, so it simply gets no section; the template is copied at
creation and is not retro-fitted. The prompt gains at most ~4 000 characters, which the
per-turn context already budgets for.
