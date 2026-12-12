# D-20261207-passkey-enforcement-and-email-recovery — Passkey enforcement and email recovery

**Status:** accepted (2026-12-07)

**Context.** D-20261206 made passkeys additive: an account used a passkey only after opting into
`passkey_only`, and recovery was ten single-use codes. Two deployment needs were left open:
"make every user sign in with a passkey" (a project-wide policy, not a per-user switch) and
"recover an account through its mailbox" (a self-service path that does not start from printed
codes). Both are extensions of the same credential, not a new auth method.

**Decision.**

1. **Enforcement is a project policy**: `auth.passkeys.enforcement` is `"off"` (default),
   `"enrolled"` or `"all"`. `"enrolled"` refuses the password for any account that has at least
   one credential; `"all"` refuses it for every account. The policy never changes
   `users.passkey_only` (that remains the user's own switch) and never deletes a password hash:
   the gate is evaluated at login, so turning the policy back off restores the previous behaviour.
2. **The password gate stays a helper**, because the login route is app-owned (D-20261206 §8).
   `passwordLoginAllowed(user, policy)` now takes `{ enforcement, credentialCount }`; the second
   argument defaults to `"off"`, so an upgraded project that does not edit its login route keeps
   the old behaviour. `countPasskeyCredentials(db, userId)` is the exported count. The starter
   template's `POST /api/auth/login` queries the count and passes the deployment policy.
3. **SSO applies the same policy** and remains framework-owned: with `"enrolled"` an account that
   has a credential, and with `"all"` every account, is refused with `sso_passkey_required`. An
   SSO-only deployment that turns `"all"` on therefore locks out its users unless it provisions
   passkeys (or allows the emailed recovery link).
4. **`"all"` needs a bootstrap.** The password is refused even for an account with no credential,
   so the way in is a provisioned passkey, or `emailRecovery` (the link registers the first
   credential and starts a session), or an operator reset. The framework does not add an
   unauthenticated enrollment endpoint; a deployment that enables `"all"` without a bootstrap
   locks its users out, which the docs state explicitly.
5. **Email recovery is opt-in** through `auth.passkeys.emailRecovery` (default `false`) and reuses
   the D-156 delivery contract: the deployment configures `emailWebhookUrl` /
   `emailWebhookToken` in `runtime`, and the framework POSTs `{ to, subject, text }`. The link is
   `<public origin>/recover/email?token=...`; the project owns that page (the starter ships it).
6. **The token is a single-use server row**: `auth_passkey_recovery_tokens` stores
   `id = sha256(token)` (RLS-scoped like the other auth tables), a 15-minute `expires_at` and
   `used_at`. The plaintext token exists only in the email. Issuing retires every earlier link of
   that user (rotation), so only the newest email works; `POST /recover/email/options` burns the
   row with a `used_at IS NULL` latch and then issues
   the normal `recover` challenge, so an abandoned ceremony cannot replay the link.
7. **Recovery registers a passkey, nothing else.** It reuses `/recover/verify`, which inserts the
   new credential, sets `passkey_only = false` and starts a session. It never resets the password
   and never returns a password. A mailbox compromise therefore yields a passkey (and a notice-free
   new credential), which is exactly why the channel is opt-in and the link is short-lived.
8. **No enumeration.** `POST /recover/email` answers `202 { sent: true }` for every syntactically
   valid address; a token is created only for an existing, non-service account. In
   `development`/`test` without a webhook the link is returned as `devLink` so the demo works
   without a mailbox; in production a missing webhook is `500 passkey_misconfigured` and a refused
   delivery is `502 passkey_email_failed`.
9. **The public policy slice is readable**: `GET /config` returns
   `{ enforcement, emailRecovery }` so the login page can show the recovery entry point without a
   session. It is `404` when the feature is disabled, like the rest of the namespace.

**HTTP additions** (all `404 { code: "not_found" }` when the feature — or, for the email
endpoints, the channel — is disabled):

| Endpoint | Auth | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /config` | none | — | `{ enforcement, emailRecovery }` | — |
| `POST /recover/email` | none | `{ email }` | `202 { sent: true, devLink? }` | 400 `invalid_input`, 500 `passkey_misconfigured`, 502 `passkey_email_failed` |
| `POST /recover/email/options` | none | `{ token }` | `{ options }` + challenge cookie | 400 `passkey_recovery_invalid` |

**Config** (Appendix B, validated by `@facilis.dev/core`; a policy or channel on a disabled
feature is a boot error):

```ts
auth: {
  passkeys: {
    enabled: true,
    enforcement: "enrolled", // "off" | "enrolled" | "all"
    emailRecovery: true,     // needs runtime.emailWebhookUrl in production
  },
}
```

**Data.**

```
auth_passkey_recovery_tokens  id (sha256(token)), user_id, created_at, expires_at, used_at, tenant_id
```

The table carries the standard `rlsForTable` policies and `enableRLS()`; issuing and consuming run
through the audited `ctx.sudo` elevation, with an `actor`, because the flow starts before a
session. The starter template's `db/schema.ts` re-exports it.

**Consequences and limits.**

- Email recovery makes mailbox control a recovery factor: the "passkey-only" posture no longer
  excludes a compromised mailbox. Mitigations are the opt-in flag, the 15-minute single-use token,
  the generic response, the audit entry and the fact that the link cannot reset a password. A
  deployment that wants a stronger binding must verify addresses (D-156) and treat mailbox
  security as part of account security; the framework does not force verification because the
  starter template has no verification flow.
- `"all"` is a lockout risk by design. The starter template uses `"enrolled"`; `"all"` is for
  deployments that provision credentials or run the email link.
- The endpoints are not separately rate-limited (matching the SSO start route): a deployment
  should throttle `/recover/email` at its edge if it needs to. Requesting a link does not consume
  anything, so retries are cheap for the user and for an attacker alike.
- The recovery link is origin-bound through `publicOrigin`, exactly like the WebAuthn relying
  party: a production deploy must set `FACILIS_PUBLIC_ORIGIN`, otherwise the mailed link points at
  the request origin.
- An existing session is not revoked when a recovery completes; the new credential is simply
  added. Revoking every session belongs to a future account-security decision.
