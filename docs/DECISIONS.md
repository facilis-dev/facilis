# Decision log

ADR-style log for Facilis. The contract lives in [`docs/SPEC.md`](./SPEC.md); this log records
decisions taken **around** the spec (toolchain, conventions, ambiguities resolved) so they are not
re-litigated or lost.

Format: `D-0NN — title` (legacy) or `D-YYYYMMDD-<slug> — title` (new) · **status** (accepted / open) · context · decision · consequences.

**One file per decision.** Legacy entries are `D-0NN-<slug>.md`; new entries are
`D-YYYYMMDD-<slug>.md` (UTC creation date) in [`docs/decisions/`](./decisions/). The date replaces
the sequential "next number" so parallel branches never race for the same ID, and the index
(`decisions/README.md`) is generated locally by `pnpm decisions:index` and **gitignored** — never
committed, so it is never a merge conflict. A `D-…` reference in code or docs resolves to the file
whose name starts with that ID (for new entries the ID includes the slug).

**To add a decision.** Create `docs/decisions/D-<YYYYMMDD>-<slug>.md` (today's UTC date) —
`# D-<YYYYMMDD>-<slug> — title` as the first line, `**Status:** accepted (YYYY-MM-DD)` on the next
one. `node scripts/check-decisions.mjs` (part of `pnpm lint`) rejects a duplicate ID, an invalid
date, and a slug that does not match the title. Run `pnpm decisions:index` to browse the local
index; never commit it. This page is stable: it carries the reading guide and the open items, and
adding a decision never edits it.

**Rebasing a branch that still uses the old scheme.** Drop any change to
`docs/decisions/README.md` (`git rm --cached docs/decisions/README.md` if the branch tracks it) —
the index is now gitignored. If the branch's `D-0NN` number duplicates one already on `main`,
rename the branch's file to `D-<YYYYMMDD>-<slug>.md`, update its heading and every reference to it,
and re-run the gate.

**Reading guide.** Each file describes what is in force. A decision that a later one replaces is
deleted rather than kept, so there is no superseded history to read; when a later decision replaces
only part of an earlier one, both files name the part. The "Open items" table at the end lists what
is still undecided.

---

## Open items (post-MVP)

Resolved items (kept only so their O-IDs stay resolvable): O-001 flat i18n keys; O-002 the closed
`FacilisErrorCode` registry; O-003 single-tenant deployments; O-004 no block supply chain (D-131);
O-006 public npm (D-164); O-007 no enforced model default (D-045); O-008 no boot for Release
Preview (D-086); O-009 write scope (D-084/D-167); O-014 the JSONL log pipeline (D-119); O-016 the
PTC runtime (D-101/D-103); O-022 project `.env` loading (D-20261210-the-vendor-pin-follows-facilis-main).

| ID | Question | Proposed default | Needed by |
|---|---|---|---|
| O-005 | Standalone starter repo: one, or several? | the template kinds ship from `examples/*` (D-168); a standalone repo is still undecided | — |
| O-010 | Auth schema drift: Drizzle (`tenantId` notNull) vs SQL seed PK/NOT NULL | reconcile in `@facilis.dev/auth/db`; one source (Drizzle schema) generates the SQL | Phase 1 (auth) |
| O-011 | Data Explorer connection when the app runs in its own preview tab and in the isolated preview modes | **partly resolved by D-097:** the live transport is kernel-mediated (same-origin `/preview/<port>/…` through the Studio's SW), so a popped-out preview works in modes A/B. Still open: declared tables from `@facilis.dev/analyze` for a project that is not running, and preview mode C (wildcard origins register no same-origin SW) | Phase 3.5 follow-up |
| O-012 | Query console RLS mode: the console runs as the connecting superuser (developer preview), so it does not show what a user sees | add the SPEC §11.2 selector — run the statement as `facilis_app` with a chosen `app.*` scope, next to the developer mode | Phase 3.5 follow-up |
| O-013 | Views in analyzer facts, graph and reverse lookup | **resolved for the project graph by D-160:** `ViewFact` becomes a `view:<name>` node (invoker/definer, permission, base tables), a route that declares a view in `dbTables` gets a `route-view` edge and the declared base tables get `view-base` edges; `defineView` facts and the validator were D-157. Still open: the Entity Explorer's declared views and its reverse lookup | Phase 4 (Entity Explorer half) |
| O-015 | Definer-view reads are permission-gated but not logged per query | keep reads unaudited (a view is a table-like resource); if read provenance is required, add an explicit route helper or a database-level statement audit (`pgaudit`/log-statement), not a per-query framework hook | Phase 4 |
| O-017 | Background jobs: a workflow/chaining construct, retention & pruning of `facilis_jobs`, exponential backoff, multi-instance/distributed workers, a dev-only inspection endpoint | **durable claim/attempt counters are the seam; a workflow is a separate construct** (docs/JOBS.md §10) — design approved in D-135 ([WORKFLOWS.md](./WORKFLOWS.md)); W1–W3 landed (SPEC §7.10); retention/pruning and the dev-only inspection endpoint remain | Phase 7+ |
| O-018 | AI chat UX: the IDE transcript should feel like the harness's session view — light and dense, one collapsed line per step (reasoning, model call, program) expanding on click instead of bordered cards — plus a "compact" mode and file attachments in the composer | recorded in [CHAT-UX.md](./CHAT-UX.md). Owner decision 2026-11-07: **"compact" means context compaction** (summarize older turns into one replayable message), not a density switch; the density/style work remains a later visual slice. Attachments: project files as path references read with the PTC tools first; OS files/images only once the multimodal message format exists — **pasted screenshots landed in D-113**; the lighter transcript landed in D-114. **Context compaction landed in D-133** (header action, `ChatState.summary`, replay swap, marker row). Remaining: the project-file picker; the 2026-11-12 owner review added Markdown, the queued-message inbox and multiple conversations (D-172) | IDE chat polish, after the preview tools (D-111 landed) |
| O-019 | Log retention and tamper evidence beyond a local file: WORM storage, an HMAC-keyed chain, and external sinks (S3/Syslog/OTLP) | D-119 gives the file/stdout pipeline with a SHA-256 `seq`/`prevHash` chain and delegates WORM/retention to the deploy's log platform. Add an optional HMAC key per deployment (`FACILIS_LOG_HMAC_KEY`) and a `committed`/`rolled_back` entry for the request transaction before this is called tamper-proof | Phase 7+ |
| O-020 | SSO depth: IdP-initiated SAML, SCIM provisioning, refresh tokens/session sync, TOTP/WebAuthn as a second factor | keep SP-initiated SAML, JIT linking/provisioning and password+SSO only; each of the four is a separate contract (and 2FA needs a second credential table, not a provider flag) | Phase 7+ |
| O-021 | Enumerated prerendering of dynamic param routes (`/posts/:id` → concrete instances) | D-202 keeps param routes ineligible (fail closed); enumeration needs per-instance declaration, data fetch and canonical/sitemap rules — a separate contract slice | Post-MVP, after epic #79 lands |

When an item is decided, move it to the resolved list and name the resolving decision; update
`docs/SPEC.md` if a contract changes.
