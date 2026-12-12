# D-20261206-passkey-authentication — Passkey authentication

**Status:** accepted (2026-12-06)

**Context.** Facilis auth ships passwords, sessions, email verification, API clients and SSO; nothing in the framework or in a generated project knows WebAuthn. The only mentions of WebAuthn are O-020 and D-120, which put it out of scope as a **second factor for SSO** — a different question from a passkey as a first-factor credential. A generated project today can only log a user in with a password (or an SSO provider), so a browser-backed, phishing-resistant credential is missing from the product's default auth surface.

**Decision.**

1. **Passkeys are a framework-owned auth surface**, implemented like SSO (D-120): the protocol lives in `@facilis.dev/auth`, the HTTP namespace `/api/auth/passkey/**` is registered by `@facilis.dev/nitro` in dev and production, and the app only adds UI. Opt-in through `auth.passkeys.enabled` (default `false`); the starter template enables it, so every newly generated project has it. An app that does nothing keeps today's behaviour.
2. **Additive by default.** Registering a passkey does not remove the password. Login accepts a password or a passkey unless the account opted into passkey-only.
3. **Passkey-only is per user and opt-in**, with recovery mandatory at activation: the switch is refused without a recovery-code set, so "only passkeys" can never be a one-way door.
4. **Recovery is a break-glass credential**, not a second login method: ten single-use codes, generated at activation and shown once, stored as `sha256(code)`. A recovery code plus an email address proves the account and lets the user register a new passkey; it also turns passkey-only off, because that is the supported self-service escape from a lost authenticator. The code is consumed when the options are issued (`/recover/options`), so an abandoned ceremony burns one code: that is the price of a single-use code that `/recover/verify` no longer needs to receive. Losing the codes and every passkey is an operator reset (documented), never an unauthenticated reset endpoint.
5. **The relying party is derived, not hardcoded.** `expectedOrigin` is `runtime.publicOrigin` (D-224) when set, otherwise the request origin; `rpID` is `auth.passkeys.rpId` or the origin's hostname, and `auth.passkeys.origins` may add dev/preview origins to the accepted set. Credentials are origin-bound by WebAuthn, so a passkey registered in the IDE preview is not valid on the deployed domain: the UI says so (`auth.passkeys.preview_notice` in the template) and the docs repeat it.
6. **Attestation is `none`** (no attestation CA, no certificate chain). Verification uses `@simplewebauthn/server` (pinned, ESM, WebCrypto-only, no native deps); the template's browser side uses `@simplewebauthn/browser`.
7. **User verification**: creation asks for `preferred`, login verifies with `requireUserVerification: false` for password accounts and `true` for passkey-only accounts — the strict posture applies exactly where the passkey is the only credential.
8. **Password login is gated by a helper, not by middleware**: `passwordLoginAllowed(user)` (exported by `@facilis.dev/auth`) is `!user.passkeyOnly`. The starter template's `POST /api/auth/login` calls it after `verifyPassword` and answers `403 { code: "passkey_required" }`; the framework cannot intercept an app-owned route, so the gate is a documented contract of the template plus a test. SSO is framework-owned, so the identity resolution inside the SSO login flow refuses a passkey-only user with `sso_passkey_required` when the feature is enabled.
9. **Challenge state is a server row plus a cookie**: `auth_passkey_challenges` (single use, 5-minute TTL, `id = sha256(random)`) bound to a `purpose` (`register`, `login`, `recover`) and, for `register`/`recover`, to a user; the id travels in an HttpOnly, SameSite=Lax cookie scoped to `/api/auth/passkey`. No challenge is ever sent back to the client for reuse.
10. **Every login/registration verification is a system-scoped, audited write** (no session exists during recovery/login), following the SSO state pattern; credential and recovery-code mutations are audited with a `passkey.*` action.

**Storage.**

```
users.passkey_only              boolean not null default false      (RLS table, D-136)
auth_passkeys                   id, user_id, credential_id (unique), public_key (COSE, base64url),
                                counter, transports, aaguid, label, created_at, last_used_at, tenant_id
auth_passkey_challenges         id (sha256), user_id (null for login), purpose, challenge,
                                created_at, expires_at, tenant_id
auth_passkey_recovery_codes     id (sha256(code)), user_id, created_at, used_at, tenant_id
```

All three tables carry the standard `rlsForTable` policies and `enableRLS()`; writes before a session run through `ctx.sudo` (with an `actor`) and are audited. The starter template's `db/schema.ts` re-exports the new tables so the release artifact (D-158) carries their DDL.

**HTTP contract** (`/api/auth/passkey/**`, all `404 { code: "not_found" }` when the feature is disabled):

| Endpoint | Auth | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /credentials` | session | — | `{ credentials: [{ id, label, createdAt, lastUsedAt, transports }] }` | 401 |
| `PATCH /credentials/:id` | session | `{ label }` | `{ credential }` | 400, 401, 404 |
| `DELETE /credentials/:id` | session | — | `{ ok: true }` | 401, 404, 409 `passkey_last_credential` (the last credential is never deleted, even with a password) |
| `POST /register/options` | session | — | `{ options }` + challenge cookie | 401 |
| `POST /register/verify` | session | `{ response, label? }` | `{ credential }` | 400 `passkey_verification_failed`, 401, 409 `passkey_credential_exists` |
| `POST /login/options` | none | — | `{ options }` + challenge cookie | — |
| `POST /login/verify` | none | `{ response }` | `{ user }` + session cookie | 400 `passkey_verification_failed` |
| `POST /only` | session | `{ password? }` | `{ recoveryCodes: string[] }` | 400 `passkey_required`/`invalid_password`, 409 `passkey_only_enabled` |
| `POST /only/disable` | session | `{ password? , recoveryCode? }` | `{ ok: true }` | 400 `invalid_password`/`passkey_recovery_invalid`, 409 `passkey_only_disabled` |
| `POST /recover/options` | none | `{ email, recoveryCode }` | `{ options }` + challenge cookie | 400 `passkey_recovery_invalid` |
| `POST /recover/verify` | none | `{ response, label? }` | `{ user }` + session cookie | 400 `passkey_verification_failed` |

Serialized options/response types are the library's `RegistrationResponseJSON` / `AuthenticationResponseJSON` (base64url fields). `label` is free text, at most 64 characters, trimmed; the first credential defaults to the user agent's platform name client-side, never trusted server-side. All responses are `cache-control: no-store`; bodies are validated with Zod.

**Config** (Appendix B, validated by `@facilis.dev/core`):

```ts
auth: {
  passkeys: {
    enabled: false,          // starter template: true
    rpName: "Facilis app",   // shown by the platform during registration
    rpId: undefined,         // default: hostname of publicOrigin/request origin
    origins: [],             // extra accepted origins (dev preview, staging)
  },
}
```

**Consequences and limits.**

- The passkey is bound to the origin that created it: a credential registered in the Studio preview (`http://localhost:5173`) does not work on the deployed domain; production needs `FACILIS_PUBLIC_ORIGIN` and re-registration. This is WebAuthn, not a Facilis limitation, and it is surfaced in the UI.
- The password gate lives in the app-owned login route. Projects generated before this decision keep their old template until regenerated or edited; the framework exposes the helper and documents it in `AUTH.md`.
- Recovery codes are a credential of the same strength as a passkey for account takeover: the docs say to store them like passwords; an attacker holding both a recovery code and the password can turn passkey-only off.
- SSO second factors (TOTP/WebAuthn-as-2FA) remain out of scope (O-020); this decision only adds a first-factor credential.
- A user who loses every passkey and every recovery code needs the operator. The reset procedure (delete the user's `auth_passkeys` rows, set `passkey_only = false`) is documented, not automated.
- The anonymous `options` endpoints mint one 5-minute challenge row per request and are not separately rate-limited, matching the SSO start route; an edge rate limit is the deployment's control for request flooding, and a login still cannot succeed without a signature over the stored challenge.

**Verification.**

- `@facilis.dev/auth` unit tests drive a software authenticator (P-256 over WebCrypto, `fmt: none` attestation) through registration, login, counter handling, recovery and passkey-only transitions, including replay (challenge reuse), wrong origin, wrong RP ID, unknown credential and stale counter.
- `@facilis.dev/nitro` route tests cover the namespace: disabled feature, missing/expired challenge, session-required endpoints, the 409 last-credential guard and session creation on login/recovery.
- `examples/starter-app` tests cover the passkey client (cancellation, feature-disabled 404, error-code mapping, request shapes) and the `passkey_required` gate in the login route.
- **HTTP end to end**, against the real `vite dev` server and PGlite (not mocks): register an account, add a passkey, enable passkey-only and read the ten codes, watch password login answer `403 passkey_required`, hit the last-credential guard, log in anonymously with the passkey, recover with one code (new credential, passkey-only off, code rejected on reuse) and confirm password login is restored. This is the gate that proves the route/cookie/CSRF/session glue, because the route tests mock the protocol and the protocol tests mock the HTTP layer.
- Definition of done: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`. The browser path (preview iframe + a real platform authenticator, or CDP `WebAuthn.addVirtualAuthenticator`) could not run in the development container — Chrome for Testing is installed but its system libraries are absent — so it stays a manual check and a follow-up for `pnpm ide:smoke`; the HTTP harness above covers the same server flow without a browser.
