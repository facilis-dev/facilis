import { z } from "@facilis.dev/core/zod";
import { eq } from "@facilis.dev/db/pg-core";
import { defineAuthorizedHandler, fail } from "@facilis.dev/core";
import {
  beginTotpChallenge,
  countPasskeyCredentials,
  createSession,
  hasConfirmedTotp,
  normalizeEmail,
  passwordLoginAllowed,
  totpLoginGate,
  users,
  verifyPassword,
} from "@facilis.dev/auth";
import { setSessionCookie, setTotpChallengeCookie } from "@facilis.dev/nitro/session";
import config from "~/facilis.config";

// A valid PBKDF2 hash of a throwaway password (600k iterations, D-148). The route verifies it
// when the account does not exist or has no password, so the PBKDF2 cost — and therefore the
// response time — is the same whether the email exists or not.
const DUMMY_PASSWORD_HASH =
  "pbkdf2-sha256$600000$RmFjaWxpc0R1bW15U2FsdA==$R2c7KfLrtYyb8TrjXFu297bFQ85/YdT+ZBqc1GLuiEc=";

/**
 * 403 for a passkey-only account. The code is passkey-specific, not one of the framework's
 * FacilisErrorCode values, so the body is written here instead of going through fail().
 */
function passkeyRequired(): Response {
  return new Response(JSON.stringify({ code: "passkey_required" }), {
    status: 403,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/**
 * 403 when auth.totp.enforcement is "required" and the account never enrolled: a stable code,
 * like the passkey gate above, so the client can offer enrollment instead of a session.
 */
function totpEnrollmentRequired(): Response {
  return new Response(JSON.stringify({ code: "totp_enrollment_required" }), {
    status: 403,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export default defineAuthorizedHandler(
  {
    permission: [],
    // Canonical form before the lookup: one account per email, regardless of case (D-150).
    body: z.object({ email: z.email().transform(normalizeEmail), password: z.string().min(1) }),
    dbTables: [
      "users",
      "sessions",
      "auth_passkeys",
      "auth_totp_credentials",
      "auth_totp_challenges",
    ],
    dbColumns: [
      "users.email",
      "users.isService",
      "users.passkeyOnly",
      "sessions.userId",
      "auth_passkeys.userId",
      "auth_totp_credentials.userId",
      "auth_totp_credentials.confirmedAt",
      "auth_totp_challenges.userId",
    ],
    // Brute force is throttled per client before the PBKDF2 comparison (SEC-04, D-152).
    rateLimit: { maxRequests: 10, windowMs: 60_000 },
    description: "Log in and start a session.",
  },
  async (event, { body, db, log, sudo }) => {
    // The lookup runs before a session exists, and the tightened users policy requires an
    // identity: an anonymous ctx.db read returns zero rows. The audited system elevation is the
    // one documented path for a pre-identity read
    // (D-20261212-authentication-reads-are-a-definer-surface).
    const user = await sudo(
      {
        actor: "system:auth",
        operation: "auth:login:lookup",
        reason: "The password login resolves the account by email before a session exists.",
        tables: ["users"],
      },
      async (elevatedDb) => {
        const [row] = await elevatedDb
          .select({
            id: users.id,
            passwordHash: users.passwordHash,
            isService: users.isService,
            passkeyOnly: users.passkeyOnly,
          })
          .from(users)
          .where(eq(users.email, body.email))
          .limit(1);
        return row;
      },
    );

    // Same response AND the same PBKDF2 cost for an unknown email, an account without a
    // password and a service account: no enumeration by body or by timing (SEC-11). Service
    // accounts have no password and never start an interactive session.
    const passwordHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    if (user === undefined || user.passwordHash === null || user.isService) {
      await verifyPassword(passwordHash, body.password);
      log.audit({ operation: "auth:login", outcome: "failed", errorCode: "unauthorized" });
      return fail("unauthorized");
    }
    if (!(await verifyPassword(passwordHash, body.password))) {
      log.audit({ operation: "auth:login", outcome: "failed", errorCode: "unauthorized" });
      return fail("unauthorized");
    }

    // Passkey-only accounts keep the hash (it is what just verified) but must sign in with a
    // passkey: the framework helper owns the gate because this is an app-owned route
    // (D-20261206). The deployment policy widens the same gate: "enrolled" refuses the password
    // once a credential exists, "all" refuses it for everyone (D-20261207). No session is
    // created and no cookie is staged.
    const passkeyPolicy = config.auth.passkeys.enabled ? config.auth.passkeys.enforcement : "off";
    const credentialCount = await countPasskeyCredentials(db, user.id);
    if (!passwordLoginAllowed(user, { enforcement: passkeyPolicy, credentialCount })) {
      log.audit({ operation: "auth:login", outcome: "failed", errorCode: "passkey_required" });
      return passkeyRequired();
    }

    // TOTP second factor (D-20261211): only this password path is challenged. A confirmed
    // credential always asks for the code; the "required" policy additionally refuses an
    // account that never enrolled. A passkey login never reaches this route, and SSO delegates
    // MFA to the IdP, so neither consults the gate. The challenge write runs in the audited
    // system elevation because there is no session yet.
    const totp = config.auth.totp;
    const gate = totpLoginGate(totp, await hasConfirmedTotp(db, user.id));
    if (gate.action === "enrollment_required") {
      log.audit({
        operation: "auth:login",
        outcome: "failed",
        errorCode: "totp_enrollment_required",
      });
      return totpEnrollmentRequired();
    }
    if (gate.action === "challenge") {
      const challengeId = await beginTotpChallenge({ config: totp, db, system: sudo }, user.id);
      setTotpChallengeCookie(event, challengeId);
      // The password factor succeeded; the login stays unfinished until the code verifies.
      log.audit({
        operation: "auth:login",
        outcome: "succeeded",
        details: { method: "password", step: "totp_required" },
      });
      return { mfa: "totp" };
    }

    // Starting the session is a write, and the request is still anonymous: the sessions policy
    // inherits the parent users row, so it needs the same identity the lookup used.
    const session = await sudo(
      {
        actor: "system:auth",
        operation: "auth:login:session",
        reason: "The password factor succeeded before a session exists.",
        tables: ["users", "sessions"],
      },
      (elevatedDb) => createSession(elevatedDb, user.id, { ttlMs: config.auth.sessionDurationMs }),
    );
    // h3's setCookie under the hood: it stages the cookie on the event's response headers,
    // the only surface that survives this response path (D-038).
    setSessionCookie(event, session.id, { ttlMs: config.auth.sessionDurationMs });
    // Audit the successful password sign-in by method only: never the email or password.
    log.audit({ operation: "auth:login", outcome: "succeeded", details: { method: "password" } });

    return { userId: user.id };
  },
);
