# Audited elevation v3: sudo as a service-account impersonation

**Status:** the analysis that produced
`D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role`, now in force. It keeps
the contract of D-099 (the audited elevation) and replaces its mechanism: no `facilis_system`
Postgres role, no `BYPASSRLS`, no `SET ROLE`. The elevation becomes "act as the service account
of this tenant", inside the same savepoint, with the same audit entries. §2 and §7 are the
inventory and the plan at the time; the target stated below is the decision's.

Supersedes the *mechanism* of D-099; the decision in force is
`D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role`: one API, `actor` required
only without a session, `system` for requests and `jobs` for job attempts.

---

## 1. Model

Three principals, only one of them a Postgres role.

| Principal | Postgres identity | How it is represented | Who can reach it |
|---|---|---|---|
| Request caller | `facilis_app` under RLS | `app.tenant_id`, `app.user_id`, `app.roles` from the session | any handler through `ctx.db` |
| Service account | `facilis_app` under RLS | a real `users` row with `is_service = true`; its roles come from `user_roles` | `ctx.sudo`, which impersonates `system` (requests) or `jobs` (job attempts) |
| Operator | the owner/admin connection, outside the runtime | release artifact + seed statements | the deploy step only |

Consequences:

- **One connection identity.** `facilis_app` carries DML on every table it must reach; the
  class of a table is still encoded in grants (`ensureAppRole`), so `roles`/`role_permissions`
  remain unreachable by the runtime — and now they are *actually* unreachable, because no
  second role can bypass RLS or the missing grant.
- **The power is a policy decision.** A service account gets what its roles grant in the
  policies that mention them. Nothing is granted implicitly; a policy that ignores
  `app.roles` does not become wider because the caller is a service account.
- **Jobs have their own account.** The executor runs each attempt as the `jobs` service
  account, so a job's rows come from the same policies as everyone else's.

## 2. Surface inventory

Everything that names the current mechanism. Line references are from `main` at `e180fcf`.

### 2.1 `@facilis.dev/db`

| File | What it does today | Change |
|---|---|---|
| `src/sudo.ts:30-58` | `ensureSystemRole`: creates `facilis_system` `BYPASSRLS`, grants DML on every table, membership to `facilis_app` | delete; nothing replaces it (service accounts have no Postgres role) |
| `src/sudo.ts:72-100` | `runWithSystemRole`: `SET LOCAL ROLE facilis_system` + `app.sudo_id` | replace the role switch with `set_config('app.user_id'|'app.roles'|'app.sudo_id')` and restore all three afterwards |
| `src/sudo.ts:96-161` | `runAsSystem`: audit `started` → savepoint → guard → audit `succeeded/failed` | keep; actor becomes the service account id, plus the job label |
| `src/sudo-audit.ts` | stdout JSONL sink, fail closed | keep; add `serviceUserId` to `SudoAuditEvent` |
| `src/policy.ts:118-143` | `runWithPolicyScope`: `SET LOCAL ROLE facilis_app` + the four GUCs | keep as is; the impersonation sets the same GUCs mid-transaction |
| `src/policy.ts:60-112` | `ensureAppRole`: grants by live RLS state, revokes the rest | keep; it is now the only grant boundary |
| `src/index.ts:149` | re-exports | drop `ensureSystemRole`, `SYSTEM_ROLE` |

### 2.2 `@facilis.dev/core`

| File | What it does today | Change |
|---|---|---|
| `src/sudo.ts:26-55` | two options types and two wrappers: `sudo` requires a session (401 otherwise), `system` is the anonymous variant | collapse into one `sudo`; see §3.1 |
| `src/sudo.ts` (nesting guard) | one elevation per request | unchanged |
| `src/route.ts:244-245` | wires `createElevationContext` into the handler context | unchanged shape |
| `src/raw-route.ts:73` | same for raw routes | unchanged |

### 2.3 `@facilis.dev/nitro`

| File | What it does today | Change |
|---|---|---|
| `src/runtime/system-role.ts` | boot step `provisionSystemRole`, warning `system_role_failed` | delete file and its call in `bootstrap.ts` |
| `src/runtime/jobs/executor.ts:20-38` | `runAsSystem({ actor: "system:job:<name>" })` | run as the `jobs` service account; the actor label keeps the job name |
| `src/runtime/jobs/db-store.ts:60-62` | queue scope is `{ tenantId, permissions }` | add `userId` (the jobs service account) so queue policies and audit see the actor |
| `src/runtime/workflows/dispatch.ts:81,120` | `runWithPolicyScope(…, { tenantId })`, no user | same addition; tasks bind through their own store's scope |
| `src/routes/passkey.ts:257`, `src/routes/sso.ts:181`, `src/routes/totp.ts:171` | pass `system: ctx.system` into the runtime context | `sudo: ctx.sudo` |
| `src/runtime/passkeys-http.ts:44,97`, `sso.ts:52,140`, `totp-http.ts:44` | `SystemRunner` in the request context | renamed `SudoRunner`, same shape |
| `src/session-cookie.ts`, `src/runtime/bootstrap.ts` | boot order: roles, then queue | boot must also resolve the service accounts and fail loudly when missing |

### 2.4 `@facilis.dev/auth`

| File | What it does today | Change |
|---|---|---|
| `src/seed.ts:45-60` | `seedStatements`: roles + role_permissions | add the service-account rows (`users` + `user_roles`) |
| `src/tables.ts:46` | `users.is_service`, already refused by login (`session.ts:83`) | unchanged; it is the identity of a service account |
| `src/api-clients.ts:106` | already creates a service user (`isService: true`) | unchanged; it is the in-code precedent |
| `src/totp/`, `src/passkeys/`, `src/sso/` (`deps.ts`/`state.ts`/`identity.ts`/`flow-deps.ts`) | callbacks that take the system runner | but take the renamed sudo runner; the runner now impersonates |
| `src/session.ts:124-183` | deployment-tenant scope on every request | unchanged; it is what makes anonymous reads work today |

### 2.5 Analyzer, AI rules, IDE

| Surface | Effect |
|---|---|
| `packages/analyze/src/passes/route-elevation.ts` | detection of `ctx.sudo`/`ctx.system` call sites: unchanged |
| `packages/analyze/src/passes/route-tables.ts:33` (D-137) | "system-only table in a route's `dbTables`": unchanged, and now enforced by reality |
| `packages/analyze/src/passes/schema-class.ts` (D-211) | class markers: unchanged |
| `packages/ai/src/rules/raw-sql-system-tables.ts` | message text mentions the system identity: update wording |
| IDE `framework-analysis.test.ts` / `starter-contract.test.ts` | node/edge counts change only if the graph gains or loses a node; expected to be unchanged |

### 2.6 Documentation

| File | Sections |
|---|---|
| `docs/SPEC.md` | §8.4.5 (no Postgres roles), §8.4.6 (classes), §8.4.7-ish sudo/session rules, §5.3/§8.4.2 seed, the release artifact section |
| `docs/POSTGRES.md` | §3 (least privilege), §4 (provisioning: `ensureSystemRole` disappears) |
| `docs/LOGS.md` | the audit pipeline and the sudo entries |
| `docs/JOBS.md` | §5 system context of an attempt |
| `docs/AI-VALIDATION.md` | elevation and table-class rules |
| `docs/DECISIONS.md` | O-014/O-015 references, D-099 moved to the resolved list |
| `docs/findings/access-escalation.md` | add a "v3" note pointing at the new document |

## 3. The elevation contract

```ts
// packages/db/src/sudo.ts — the only behavioural change
const previous = await readIdentityGucs(tx);            // user_id, roles, sudo_id
await tx.execute(sql`
  select set_config('app.sudo_id',  ${sudoId}, true),
         set_config('app.user_id',  ${service.userId}, true),
         set_config('app.roles',    ${JSON.stringify(service.roles)}, true)
`);
try {
  return await fn(guarded);
} finally {
  await restoreIdentityGucs(tx, previous);              // never RESET ROLE: there is no role
}
```

Invariants preserved from D-099: the audit `started` entry is written before the identity
changes (fail closed); the block runs in a savepoint, so a failure rolls back the data *and*
the GUCs; the guard refuses any relation outside the declared `tables`; nesting is refused
by the core wrapper, not here.

New invariants:

- The impersonation is **explicit in the audit**: `serviceUserId`, `roles`, `operation`,
  `reason`, `requestId`, `tables`, plus the observed relations on success.
- A missing or non-service account **fails closed** with a canonical code
  (`service_account_unavailable`), never with an empty scope.

### 3.1 One method, not two

`ctx.system` exists only because `ctx.sudo` refuses a caller without a session. Under the new
mechanism both do the same thing — impersonate the service account — so keeping two names would
be two spellings of one behaviour, which is exactly the confusion this refactor removes.

```ts
// one signature; the session decides how the call is attributed
ctx.sudo({ operation, reason, tables }, fn);                          // caller = session user
ctx.sudo({ actor: "system:auth", operation, reason, tables }, fn);    // anonymous, explicit actor
```

Rules that keep D-099's guarantee without a second method:

- a session caller must **not** pass `actor` (an anonymous label cannot launder a real
  identity), and an anonymous caller **must** pass it — the call fails before the audit with
  `sudo_requires_actor`, never silently;
- the audit records `serviceUserId` (always) plus `actor` (the caller id or the explicit
  label), so an anonymous elevation is as visible as a session one;
- everything else is unchanged: declared tables as a subset of `dbTables`, the runtime guard,
  the savepoint, no nesting.

This is the one breaking API change for generated projects: `ctx.system({…})` becomes
`ctx.sudo({ actor, … })`. The templates are four call sites (`starter-app` registration,
`todo-app` registration, `verify-email`, `clients`), each a rename plus the explicit
`actor`; the analyzer keeps one elevation fact instead of two.

## 4. Service accounts

- **Identity:** a `users` row with `is_service = true`, no password, no passkey, no
  recovery; login, passkey and SSO already refuse it (`session.ts:83`,
  `passkeys/recovery-email.ts:58`).
- **Roles:** normal `user_roles` rows carrying the framework's `admin` role. Two accounts ship:
  the deployment's `system` for every request elevation — session or anonymous, because a
  request never names the identity it acts as — and `jobs` for the executor, so a compromised
  queue credential is not the same credential used by the login route.
- **Addressing:** by email (`svc-system@<tenant-domain>`, `svc-jobs@<tenant-domain>`) in
  `facilis.config.ts`, resolved once at boot and cached; the unique `lower(email)` index
  makes the lookup unambiguous. A fixed UUID in config was rejected: the operator would have
  to know the id before the seed runs, which is a chicken-and-egg for a generated project.
- **Seeding:** `seedStatements` emits `INSERT INTO users … ON CONFLICT DO NOTHING` plus the
  `user_roles` row, exactly like `roles`/`role_permissions` (D-158). Dev boot applies the
  same statements through the PGlite reconcile.
- **Boot validation:** a configured account that is missing, not `is_service`, or carries
  no roles fails boot with a manifest error listing the account; it does not silently
  degrade.

## 5. Policies and tables

| Table | Class today | Class after | Why |
|---|---|---|---|
| `roles`, `role_permissions` | system-only | system-only (operator-only) | the runtime never reads them; permissions come from config |
| `users`, `sessions`, `user_roles`, `api_clients`, `api_tokens` | app-scoped | unchanged | reached by routes |
| `auth_passkeys`, `auth_passkey_challenges`, `auth_sso_states`, `auth_identities` | app-scoped | unchanged | reached pre-session through `ctx.sudo` with an `actor` |
| `auth_totp_*` | app-scoped | unchanged | enrollment post-session through `ctx.db`; verify through `ctx.sudo` |
| `facilis_jobs`, `facilis_tasks`, `facilis_workflows`, `facilis_files` | app-scoped (permission-gated) | unchanged | the service accounts carry the roles |

The `users` policy can now be tightened from "tenant present" to "identity present" if we
want anonymous reads to be impossible without the elevation; that is the change that makes the
`ctx.sudo` elevation (with an `actor`) structurally necessary for login rather than merely useful.

## 6. Jobs, tasks, workflows

`executor.ts` opens `runAsSystem({ actor: "system:job:<name>", dbTables })` today. After the
change the attempt runs as the `jobs` service account through `runAsServiceAccount`, and the
job name stays the audit actor: the queue policies keyed on
`app.permissions` keep working (the account's roles carry `jobs:read`/`jobs:exec`), the
guard keeps checking the job's declaration, and the audit records a real `user_id` instead
of a synthetic string. Tasks and workflows inherit the same scope through their dispatchers.

Open point: a job that needs a *different* identity (a scheduled report acting on behalf of
a user) is not covered by this model and would need an explicit `actor` in the job
definition. Today no job does it; the analysis flags it and stops there.

## 7. Migration sequence

| PR | Scope | Size |
|---|---|---|
| 1 | `db`/`core`: impersonation mechanism + `sudo-audit` field, unit tests | S |
| 2 | `auth`: service-account seed and resolution, boot validation | S |
| 3 | `nitro`: executor + queue scope, delete `system-role.ts`, drop `ensureSystemRole` | M |
| 4 | docs + decision, `D-099` superseded, spec sections, POSTGRES/LOGS/JOBS | M |
| 5 | templates: `ctx.system` → `ctx.sudo({ actor })` in the four example call sites and their tests | S |
| 6 | cleanup: remove `BYPASSRLS` from the dev bootstrap, delete the now-dead branches and tests | S |

PR 1 and 2 are independent of 3 (the new mechanism can exist with the old callers until the
executor switches). `main` stays green at every step.

## 8. Risks and open questions

- **The audit trail changes shape** (`serviceUserId` instead of a role switch). Operators
  consuming the JSONL need the field documented; `docs/LOGS.md` carries it.
- **Service accounts are users**: they appear in `users` counts, can be listed by an admin
  query, and must be excluded from user-facing surfaces. The `is_service` flag already
  exists; the analysis recommends a single "visible = not is_service" rule where listings
  are added.
- **Single-tenant assumption.** The service account is resolved per deployment; a
  multi-tenant deployment would need one per tenant, and the seed statements run per
  tenant. The model does not block it, but it is not implemented either.
- **Losing the engine-level escape hatch is the point and the risk.** Any future need for a
  cross-tenant operation has no escape hatch left: it becomes a policy or a job. That is
  intentional; it must be stated in the decision so the next person does not re-add one.
- **Portability improves**: `CREATE ROLE … BYPASSRLS` is a superuser operation, unavailable
  on managed Postgres (`docs/POSTGRES.md:96-98`), where today there is no elevation at all.
  After the change the elevation works anywhere the app role exists.
