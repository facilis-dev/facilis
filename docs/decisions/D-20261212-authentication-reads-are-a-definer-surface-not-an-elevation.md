# D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation — Authentication reads are a definer surface, not an elevation
**Status:** accepted (2026-12-12)

## Context

Issue #340 closes the remaining looseness of SEC-06: `users_tenant_access` required only
`app.tenant_id`, so any anonymous route that declared `users` in its `dbTables` could read every
user of the deployment's tenant through `ctx.db`. There is no reason for a request without an
identity to see users at all; the policy can require `app.user_id`.

That tightening breaks every path that reads `users`, `sessions`, `user_roles`, `api_clients`
or `api_tokens` **before** an identity exists. The credential is a cookie or a Bearer token whose
hash is the only thing the request knows; the identity is exactly what the read must discover.
The paths are:

1. `sessionMiddleware` → a cookie hash (or a Bearer hash) must resolve to a user, their roles,
   their tenant and the session's expiry.
2. Password login and registration: the user row is resolved by email before a session exists,
   and the login also inserts the `sessions` row (its policy inherits the parent `users` row).
3. TOTP verification/recovery, passkey login/recovery and the SSO callback: the account is
   authenticated but not yet signed in, and the session is created after the ceremony.
4. Boot: `resolveBootServiceAccounts` reads the deployment's service accounts by email before
   any request exists, and the elevation is unusable without them.

Running every one of these through `ctx.sudo` is not the answer: the elevation is audited, and
one entry per request is infrastructure noise that hides the entries that describe real
escalations. The read is not an escalation of the caller's authority; it is how the framework
learns who the caller is.

## Decision

**Authentication reads are a definer surface.** Two narrowly scoped `SECURITY DEFINER` functions
in `packages/auth/src/identity-functions.ts` return exactly the identity row a hash names, never
a table and never a listing:

- `public.facilis_session_identity(p_hash text)` — rows where `sessions.id = p_hash` and
  `sessions.expires_at > now()`; columns `user_id`, `tenant_id`, `roles` (json array from
  `user_roles`), `expires_at`, `is_service`.
- `public.facilis_token_identity(p_hash text)` — what `validateApiToken` resolved before:
  token hash → client → its user, the client's fixed role and the tenant, only for a token that
  is not revoked or expired and whose client is not revoked.

Both are `language sql`, `security definer`, `stable`, `set search_path = pg_catalog, pg_temp`,
fully qualified (`public.sessions`, `public.users`, …), with `revoke all … from public` and
`grant execute … to facilis_app`. `ensureIdentityFunctions(db)` is the idempotent
`create or replace` plus the two grants, run by dev boot after the schema reconcile and
`ensureAppRole`, and by the operator as part of provisioning (docs/POSTGRES.md §4).

The middleware resolves the cookie/Bearer hash through these functions and then builds the
request scope for the resolved user exactly as before: `app.user_id`, `app.roles`,
`app.permissions`, the tenant from the deployment (never from the row), `sessionHash` from the
hash, `via` from the credential. It keeps refusing `is_service` for a cookie session. Because
the functions are tenant-blind by definition, the middleware compares the resolved
`tenant_id` with the deployment's for both credentials — the boundary that RLS used to provide
for the old lookup.

The same surface carries the boot resolver, `public.facilis_service_account_identity(p_email
text)`, so `resolveBootServiceAccounts` works on a runtime connection that is already
`facilis_app`: it returns only `is_service` rows and no credential material.

**Everything else that reads before an identity is an explicit audited elevation.** The password
login and the registration duplicate check wrap their lookup in
`ctx.sudo({ actor: "system:auth", … })`; starting the session after login, the TOTP/passkey
second step and the SSO callback is a second narrow elevation (`auth:login:session`,
`auth:session:create`, `auth:sso:session`). Those are real escalations of *authority* (creating
a credential-bearing row for a not-yet-authenticated caller), they happen once per login rather
than once per request, and they belong in the trail.

`users_tenant_access` now requires both halves:

```sql
nullif(current_setting('app.tenant_id', true), '') IS NOT NULL
and nullif(current_setting('app.user_id', true), '') IS NOT NULL
```

with the restrictive tenant isolation unchanged. `validateSession` is the authenticated helper
and now requires an identity in its scope; the middleware no longer calls it.

## Rejected alternatives

- **Audited sudo per request.** The obvious way to let the middleware read is
  `ctx.sudo({ actor: "system:auth", … })` on every request. It floods the audit trail with
  infrastructure entries (one or two per request, forever) and destroys the signal the trail
  exists for: an operator cannot tell a real escalation from a page load. It also makes the
  authenticated path pay for an escalation it does not perform.
- **A `sudo` GUC flag checked by the policies.** A policy that reads
  `current_setting('app.sudo', true)` is fail-open: the flag lives in the same namespace the
  caller's scope already controls, and any code path that can set a GUC (an elevation, a raw-SQL
  route, a future helper) can set the flag without being an elevation. A boundary cannot be a
  value the party being bounded supplies.
- **Giving `sessions` (or the other credential tables) a tenant column and keeping the tenant-only
  policy.** It still does not answer "who is this" before the read: the row is tenant-visible,
  which is the finding, and the lookup would remain a tenant-wide enumeration by any anonymous
  route that declares the table. The column also duplicates the parent `users.tenant_id` and
  needs its own consistency rule.

## Consequences

- The two functions are the only runtime reads that bypass RLS, and they return one row by a
  hash the caller must already possess. PUBLIC loses EXECUTE; `facilis_app` is the only grantee.
- Provisioning grows one step. A deployment that has not run `ensureIdentityFunctions` fails
  closed: the session middleware resolves no identity (anonymous), and the boot adds an
  `identity_functions_failed` manifest warning. Dev boot runs the step automatically.
- A `facilis_app` connection can now call `facilis_service_account_identity` and learn a service
  account's id, tenant and roles from its configured email. That is deployment metadata, not a
  credential: acting as the account still needs `ctx.sudo` and its audit entry.
- The definer surface is tenant-blind. Any future consumer must compare the returned tenant with
  the deployment's, as the middleware does; the functions are not a general "read users" API.
- `createSession` on an anonymous scope now fails by design (the `sessions` policy inherits the
  parent `users` row). Every pre-session caller (example login, TOTP/passkey, SSO) elevates
  explicitly; a custom project doing the same must follow the same pattern.
- Login and registration each add one or two `system:auth` entries to the sudo trail, including
  the actor label and the service account — the audit entry is the evidence that a pre-identity
  lookup happened.

## Verification

- `packages/auth/src/identity-functions.test.ts`: one row for a live hash and none for an
  expired/unknown one; `facilis_app` can execute and `PUBLIC` (via a fresh role) cannot; an
  anonymous scoped read of `users` returns zero rows while an identified one sees them; the
  boot resolver works without a policy scope; login (lookup + `createSession`) and registration
  (duplicate probe + insert) still work inside the elevation.
- `packages/auth/src/session.test.ts`: the middleware resolves a live session and a live Bearer
  token, refuses a service account's cookie session and a foreign tenant's session.
- `packages/auth/src/tables.test.ts`: the policy's SQL is declared and the anonymous read is
  empty.
- Package suites: auth, db, nitro, both examples; repo gates `lint`, `typecheck`, `test`,
  `build`, `release:check`; the todo app's headless suite for registration/login/session.

Written by an AI agent on behalf of @kele23
