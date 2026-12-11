# D-20261211-totp-is-the-second-factor-for-password-logins-a-passkey-is-enough — TOTP is the second factor for password logins; a passkey is enough
**Status:** accepted (2026-12-11)

**Context.** Auth ships passwords, sessions, email verification, passkeys as a first-factor
credential (D-20261206, D-20261207) and SP-initiated SSO (OIDC, OAuth2, SAML). O-020 listed three
SSO-depth capabilities — IdP-initiated SAML, SCIM, refresh/session sync — and second factors
(TOTP, WebAuthn). Owner ruling on 2026-12-11: IdP-initiated SAML is not worth building; TOTP is
the second factor when the login is username and password; a passkey login is already enough.

**Decision.**

- SSO stays SP-initiated. IdP-initiated SAML is declined: it widens the ACS to unsolicited
  assertions for a flow deployments rarely use. SCIM and refresh/session sync remain out of scope,
  each a separate future contract.
- TOTP is the second factor for password-authenticated accounts. A session created by a passkey is
  exempt: possession of the credential plus its local user verification is already two factors and
  phishing-resistant, so no TOTP challenge follows it.
- Enrollment happens only after a successful authentication: the user registers the secret, proves
  one code, and receives one-time recovery codes. Disabling TOTP requires re-authentication.
- A password login for an account with TOTP enabled answers a challenge step before a session is
  issued; recovery codes are single-use and rate-limited.
- The policy is opt-in per user by default; a project can require TOTP for password logins. A
  requirement never applies to passkey-only accounts (D-20261207's posture), or it would lock them
  out.
- SSO logins delegate MFA to the IdP; no local TOTP challenge runs for them.

**Rejected.** *WebAuthn as the second factor* — a passkey is already the first factor here, so a
second WebAuthn credential adds the same factor class without new assurance. *TOTP for passkey
logins* — it puts a phishing-able step in front of a phishing-resistant login. *IdP-initiated
SAML* — rare in deployments, and it turns the ACS into an endpoint for assertions nobody
requested.

**Consequences.** O-020 is resolved by this implementation: `auth_totp_credentials`,
`auth_totp_recovery_codes` and `auth_totp_challenges` model the secret, the enrollment state and
the one-time codes, and the framework-owned `/api/auth/totp/**` namespace serves enrollment, the
password-login step and recovery. SSO behaviour is unchanged.

**Verification.** RFC 4226/6238 vectors, enrollment/challenge/recovery tests, a passkey-session
test proving no TOTP step, and `SSO.md` (already states that MFA stays with the IdP).
