# D-20261211-the-query-console-stays-a-developer-tool — The query console stays a developer tool
**Status:** accepted (2026-12-11)

**Context.** The Data Explorer's SQL console (`POST /__facilis/dev/query`,
`packages/db/src/query-console.ts`) runs one read-only statement on the connecting superuser's
connection, inside a `READ ONLY` transaction with a 5 s timeout and an outer LIMIT. RLS is
therefore bypassed, and the editor says so. SPEC §11.2 recorded that as the "developer mode" and
left a per-user/role RLS mode open as O-012. The proposed selector would run the same statement as
`facilis_app` with a chosen `app.*` scope: the machinery exists (`runWithPolicyScope` in
`packages/db/src/policy.ts`), but it needs an identity to impersonate, and choosing one is not
what a developer debugging a query is doing.

**Decision.** The console is a developer tool and ships no impersonation mode. It answers "what is
in this database", not "what does this user see"; a project that needs the second question runs
the app, which already has the user's identity and the RLS policies. The warning stays in the UI
and SPEC §11.2 records the decision instead of an open item. O-012 is closed.

**Rejected.** *An impersonation selector on the console* — it would need a user picker, an
app-scope picker and the same identity-GUC rewrite the request runtime uses, and would still be
wrong whenever the chosen identity or GUCs differ from the app's; the console would look like a
permissions preview while being a second, divergent implementation. *Removing the console* — it is
the fastest way to inspect a dev database and it cannot write.

**Consequences.** A developer who needs a user's rows runs the app as that user; the console stays
superuser-only and says so. If per-user debugging ever becomes a first-class need, it starts as a
new decision with its own contract (identity parameter, `runWithPolicyScope`, `app.*` GUCs,
tests), not as a toggle on this endpoint.

**Verification.**
| Check | Result |
|---|---|
| `docs/SPEC.md` §11.2 | developer mode recorded as the decision; no open selector left |
| Route behaviour | unchanged: dev-only guard, read-only transaction, 404 in production |
