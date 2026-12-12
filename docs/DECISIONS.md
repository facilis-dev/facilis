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
O-005 templates are the example-backed registry, not a standalone repo (D-168; D-027's gate lifted
by D-164); O-006 public npm (D-164); O-007 no enforced model default (D-045); O-008 no boot for
Release Preview (D-086); O-009 write scope (D-084/D-167); O-010 one auth schema source — Drizzle
tables with a DB-side tenant default, DDL and seed rendered by the framework (D-040, D-158/D-193);
O-012 the query console is developer-only (D-20261211-the-query-console-stays-a-developer-tool);
O-014 the JSONL log pipeline (D-119); O-015 reads are not logged per query, pgaudit/log-statement
is a deploy choice (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role/D-119); O-016 the PTC runtime (D-101/D-103); O-017 the bounded queue —
retries back off exponentially with jitter and finished job, workflow and task rows are pruned
(D-20261211-jobs-retry-with-backoff-and-the-queue-is-pruned; the dev inspection endpoint is
dropped and multi-instance workers remain out of scope, docs/JOBS.md §10); O-019 log tamper
evidence is the chain plus the deploy's WORM store
(D-20261211-log-tamper-evidence-is-the-chain-plus-the-deploys-worm-store); O-020 TOTP is the
second factor for password logins and a passkey login needs none
(D-20261211-totp-is-the-second-factor-for-password-logins-a-passkey-is-enough; SSO stays
SP-initiated, IdP-initiated SAML is declined, and SCIM and refresh/session sync remain separate
future contracts); O-022 project `.env` loading
(D-20261210-the-vendor-pin-follows-facilis-main).

Superseded decisions stay resolvable here too: D-099 audited sudo (a `facilis_system` role with
`BYPASSRLS`) is replaced by
D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role — the elevation now
impersonates a service account over the single connection identity, `facilis_app`. O-014 and O-015
keep their scope: they cover the trail, not the mechanism.

| ID | Question | Proposed default | Needed by |
|---|---|---|---|
| O-011 | Data Explorer connection when the app runs in its own preview tab and in the isolated preview modes | **partly resolved by D-097:** the live transport is kernel-mediated (same-origin `/preview/<port>/…` through the Studio's SW), so a popped-out preview works in modes A/B. Still open: declared tables from `@facilis.dev/analyze` for a project that is not running, and preview mode C (wildcard origins register no same-origin SW) | Phase 3.5 follow-up |
| O-013 | Views in analyzer facts, graph and reverse lookup | **resolved for the project graph by D-160:** `ViewFact` becomes a `view:<name>` node (invoker/definer, permission, base tables), a route that declares a view in `dbTables` gets a `route-view` edge and the declared base tables get `view-base` edges; `defineView` facts and the validator were D-157. Still open: the Entity Explorer's declared views and its reverse lookup | Phase 4 (Entity Explorer half) |
| O-018 | AI chat UX: the project-file picker in the composer — project files referenced as paths and read with the PTC tools | the lighter transcript (D-114), context compaction (D-133), pasted screenshots (D-113), Markdown, the queued inbox and several conversations (D-172) landed; OS files and images wait for the multimodal message format | IDE chat polish, after the preview tools (D-111 landed) |
| O-021 | Enumerated prerendering of dynamic param routes (`/posts/:id` → concrete instances) | D-202 keeps param routes ineligible (fail closed); enumeration needs per-instance declaration, data fetch and canonical/sitemap rules — a separate contract slice | Post-MVP; epic #79 closed 2026-11-23, so the trigger is the first page set that needs per-instance URLs |

When an item is decided, move it to the resolved list and name the resolving decision; update
`docs/SPEC.md` if a contract changes.
