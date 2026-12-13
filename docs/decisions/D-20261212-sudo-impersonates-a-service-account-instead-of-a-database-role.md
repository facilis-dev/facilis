# D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role — Sudo impersonates a service account instead of a database role
**Status:** accepted (2026-12-12)

D-099 implemented the audited elevation by switching the transaction to a framework Postgres role,
`facilis_system` (`NOLOGIN NOSUPERUSER BYPASSRLS`, membership granted to `facilis_app` so the
runtime could `SET ROLE`). Two things broke. `BYPASSRLS` is a superuser-only attribute: on managed
Postgres (Neon, Supabase, RDS) the role cannot be created at all, so the elevation has no
implementation there and the contract is not just limited, it is unimplementable on the deployment
shapes we recommend. And the model asked for a second database identity whose privileges were
granted table by table (a blanket `GRANT … ON ALL TABLES`), which contradicts the story the rest of
the security model tells: one connection identity, and RLS as the boundary. The user's rule settled
it — the app always connects as one Postgres user with the minimum rights on every application
table, and anything narrower than that is a policy question, never a connection question.

**Decision.** The runtime has exactly one Postgres identity, `facilis_app` (`NOSUPERUSER
NOBYPASSRLS`, DML only on tables whose RLS is enabled — `ensureAppRole`, D-136).
`facilis_system`, `BYPASSRLS`, `SET ROLE`, `ensureSystemRole` and the `system-role` boot step are
removed. The elevation becomes an **impersonation of a service account** — a real `users` row with
`is_service = true` and ordinary rows in `user_roles` — performed by rewriting the transaction's
identity GUCs (`app.user_id`, `app.roles`, `app.sudo_id`) inside a SAVEPOINT and restoring them in a
`finally` block. The elevation changes *who the policies think is calling*; it never changes the
database role. The elevated power is therefore exactly what the impersonated account's roles grant
in the policies that mention `app.roles`: a policy that ignores roles is not widened by sudo.

Three principals, and only three:

| Principal | Postgres identity | Who it is | Reached through |
|---|---|---|---|
| Request caller | `facilis_app` under RLS | `app.tenant_id`/`app.user_id`/`app.roles` from the session | `ctx.db` |
| Service account | `facilis_app` under RLS | a `users` row with `is_service = true`; roles from `user_roles` | `ctx.sudo` |
| Operator | the owner connection, outside the runtime | the release artifact and its seed statements | the deploy step |

**One API, no second method.** `ctx.sudo` is the only elevation, and it always impersonates the
deployment's `system` account: a request never names the identity it acts as. With a session it
takes `{ operation, reason, tables }`, records the human as the actor and rejects `actor`. Without
a session — registration, email verification, the SSO/SAML callbacks, TOTP verification — it takes
the same call plus `actor`, the `system:<purpose>` label the entry records, and omitting it fails
closed with `sudo_requires_actor` before the audit is written. `ctx.system` is removed: two names
for one audited operation taught the wrong model and split every call site, analyzer fact and
paragraph of documentation in two. Jobs are the exception that proves the rule: their elevation is
not a request, so `runAsServiceAccount` gives them the `jobs` account and keeps the job name as the
actor.

**What survives from D-099, unchanged.** The audit entry is appended before the switch, and an
unwritable sink refuses the escalation. The block runs in a SAVEPOINT of the request transaction
(or in the job's own transaction through `runAsServiceAccount`). `tables` must be a non-empty
subset of the route's `dbTables` (jobs: possibly `[]`, D-162). The runtime guard checks the
declaration and audits the observed relations. An elevation can never nest. A failure entry carries
`errorCode: handler_failed` and never the internal message. The trail is an append-only JSON Lines
stream (`facilis:sudo {…}`, default sink stdout, O-014) and never a database table, so it survives
the rollback it describes. The entry gains `serviceUserId` (the impersonated `users` row) and
`actorRoles` (the caller's own roles), while `roles` now means the effective roles inside the
block, next to `actor`, `actorUserId`, `sessionHash`, `tenant`, `route`/`method`, the route's
declared permission, `operation`, `reason`, `tables`, `requestId`, `outcome`, `errorCode` and
`duration`.

**Service accounts are ordinary users.** An `is_service` row carries no password hash, no passkey
and no recovery material, and `createSession` refuses it (D-142's rule now covers the framework's
own accounts too). The accounts are declared in `facilis.config.ts` and seeded by the release
artifact's seed statements exactly like `roles`/`role_permissions` (D-158), idempotently by email;
dev boot resolves them after the schema reconcile and fails loudly
(`service_account_missing`, `service_account_not_service`, `service_account_without_roles`) instead
of elevating into a dead identity. Two ship: `system` for the anonymous framework flows and
`jobs` for background work, each with the framework's `admin` role. `roles` and `role_permissions`
stay operator-only: an elevation never writes the role tables, and writing them remains the release
artifact's job (D-204).

**Rejected alternatives.** *Keep D-099's `facilis_system` and document the managed-Postgres gap*:
the elevation is a core security feature, and "unimplementable on the recommended deployments" is
not a documented limitation, it is a broken contract. *A `SECURITY DEFINER` function per
operation*: more DDL, no session/request metadata, and the function body becomes the permission
surface. *Adding `admin` to `app.roles` for the duration of the block* (the old optional role
option): no audit identity, no declared tables, and it silently redefines what "admin" means.
*A dedicated Postgres role per service account*: the same managed-Postgres dead end, and it
reintroduces the second identity this decision removes. *A `sudo` boolean GUC that each policy
checks*: every policy would need the branch, so a policy that forgets it silently widens — fail-open
by construction.

**Consequences.** SPEC §8.4.5 replaces the role switch with the impersonation contract, §8.4.6
states that the only Postgres role is the app role, §5.2/§5.6/§7.9 name `runAsServiceAccount` and
the two accounts, §8.4.2 seeds them, and §7.4 describes the single `ctx.sudo` with the `actor`
rule. `docs/POSTGRES.md` loses its `BYPASSRLS` caveat: the elevation now works on any Postgres the
app role can reach. Service accounts are visible in user listings and in any `users` query an admin
runs, because they are users — hiding them would need a third visibility rule, and an operator
seeing them is correct. The security model loses its last engine-level escape hatch by design: a
future cross-tenant need is a policy or a job, never a new sudo. Service accounts are single-tenant
in this model (one deployment, one set), like everything else (O-003).

Two consequences showed up while implementing it, and both are the model working as intended.
*Provisioning an API client is deployment-time work*: `createApiClient` used to validate the role
against the `roles` table, which is system-only, and an elevation can no longer read it — so it
validates against the declared config instead, and a route that creates clients does so from the
bootstrap path. *The service accounts do not count as the human admin*: the seed gives them
`admin`, which would have silently disabled the operator's one-time initial-admin bootstrap
(D-150), so `registerInitialAdmin` counts only users with `is_service = false`. D-099's file is
deleted with this change, as the reading guide requires; the log's resolved list keeps the ID
resolvable for the documents that cite it as history.

**Verification.** The contract and its implementation land together (#334): `pnpm lint`,
`pnpm typecheck`, `pnpm test` (182 db, 213 auth, 349 core, 894 nitro, 308 IDE test files) and
`pnpm build` are green on the epic branch. The db suites assert the mechanism directly: the GUCs
point at the account, RLS follows them, a policy that ignores roles is not widened, the identity is
restored on success and by the savepoint on failure, a system-only table stays unreachable, and the
audit is written before any GUC changes.

---

Written by an AI agent on behalf of @kele23
