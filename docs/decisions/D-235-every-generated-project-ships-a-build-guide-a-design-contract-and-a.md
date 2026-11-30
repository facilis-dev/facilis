# D-235 — Every generated project ships a build guide, a design contract and a docs set
**Status:** accepted (2026-11-30)

**Context.** A generated project shipped `README.md` and, in the full-stack templates only,
`DESIGN.md`. There was no `docs/`, so the documentation of the product was the
documentation-*site* starter (#163) — a content site, not the app's own manual. The 0.1.12
owner trial changed 39 files across two runs and none of them was documentation. Guidance was
partial and template-specific: the docs README explained its content pipeline and the showcase
README explained nothing, so a project that started full-stack and became partly a showcase, or
the reverse, had no answer — and the assistant, which reads the template and not the intent, had
none either. D-228 made "which documentation the project gets" one of the three creation
questions, but the files it answers into did not exist.

**Decision.**

1. **One `GUIDE.md` in every template**, written from a single IDE module
   (`ide/src/facilis/project-guide.md`, imported raw) so the four copies cannot drift. It covers
   the four shapes and what each template already ships, the vetrina composition recipe, the two
   meanings of "docs", the growth matrix (app + landing, app + docs section, showcase + a form
   that persists, docs site + backend) and the tips that name the shipped feature each relies
   on.
2. **`DESIGN.md` in all four templates**, the same token contract with a short "fill this in"
   preamble: the file is example-owned (it is the project's own taste, D-185) and a test asserts
   the four copies are byte-identical. The preamble names no preset, so D-228's brief still
   fires.
3. **A docs set in the two full-stack templates**: `docs/ARCHITECTURE.md`, `docs/AUTH.md` and
   `docs/DECISIONS.md`, written from one module. A static template ships none: its content tree
   (`src/content/docs/`) is the product, not a maintainer's manual.
4. **The READMEs link, they do not duplicate.** The guide holds the mechanics; each README keeps
   how to run the project, links `GUIDE.md`, and the full-stack ones link the three docs.
5. **The prompt marks the docs as part of a change** (`prompt-patterns.ts`, "Keep the docs
   true"): a non-trivial change updates `docs/ARCHITECTURE.md`, `docs/AUTH.md` or `DESIGN.md`
   in the same turn, never as a follow-up.

**Consequences.** SPEC §4 gains `GUIDE.md` and `docs/` in the layout and the IDE-owned file
list; D-168's wrapper set grows by the documentation scaffolding, and D-185's `DESIGN.md` is now
shipped by every kind. Existing projects keep their tree — the template is copied at creation —
so the change is opt-in and the guide is not retro-fitted into them. Reading `docs/` back into
the prompt is #259; this decision only gives it something to read.

**Rejected.** A guide per template (it drifts, and a project that changed shape gets advice for
the wrong one); the guide only in the docs template (the status quo of its README); a Help panel
in the IDE instead of the project (more discoverable, but it does not travel with the project and
the assistant cannot read it); shipping a docs site in every app (overkill, and it conflicts with
#163).
