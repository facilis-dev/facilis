import { eq } from "drizzle-orm";
import {
  confirmTotpEnrollment,
  createSession,
  disableTotp,
  recoverWithRecoveryCode,
  startTotpEnrollment,
  totpStatus,
  TotpError,
  users,
  verifyTotpLogin,
  type TotpEnrollmentStart,
  type TotpStatus,
} from "@facilis.dev/auth";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { setSessionCookie } from "../session-cookie.ts";
import { totpDeps, type TotpRequestContext } from "./totp-http.ts";

/**
 * TOTP orchestration between the framework route and @facilis.dev/auth
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * Each endpoint is one function: the route resolves the path/method and the challenge cookie,
 * this layer builds the injected dependencies, calls the protocol and audits the account-level
 * events. Login and recovery create the session here, because the cookie must be staged on the
 * event response (D-038), never on a returned Response.
 */

export {
  TOTP_ROUTE_PREFIX,
  TOTP_ROUTE_TABLES,
  totpErrorResponse,
  totpJson,
  totpNotFound,
  totpUnauthorized,
} from "./totp-http.ts";
export type { TotpRequestContext } from "./totp-http.ts";

export interface TotpSessionUser {
  readonly id: string;
  readonly email: string;
}

async function loadSessionUser(db: PolicyScopedDatabase, userId: string): Promise<TotpSessionUser> {
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const user = rows[0];
  if (user === undefined) throw new TotpError("totp_user_not_found");
  return user;
}

/**
 * Creates the session and stages its cookie on the event response (D-038).
 *
 * The account is not signed in yet, so the session insert cannot run on the anonymous request
 * scope: `sessions` inherits the parent `users` row, and the tightened `users` policy needs an
 * identity. The narrow elevation covers exactly the load+insert, never the verification
 * (D-20261212-authentication-reads-are-a-definer-surface).
 */
async function issueSession(context: TotpRequestContext, userId: string): Promise<TotpSessionUser> {
  const ttlMs = context.config.auth.sessionDurationMs;
  const created = await context.sudo(
    {
      actor: "system:auth",
      operation: "auth:session:create",
      reason: "The TOTP second factor verified before a session exists.",
      tables: ["users", "sessions"],
    },
    async (elevatedDb) => {
      const user = await loadSessionUser(elevatedDb, userId);
      const session = await createSession(elevatedDb, userId, { ttlMs });
      return { user, session };
    },
  );
  setSessionCookie(context.event, created.session.id, { ttlMs });
  return created.user;
}

export function startEnrollment(
  context: TotpRequestContext,
  userId: string,
): Promise<TotpEnrollmentStart> {
  return startTotpEnrollment(totpDeps(context), context.db, userId);
}

export interface ConfirmedEnrollment {
  /** Shown once, then never again: the server keeps only the hashes. */
  readonly recoveryCodes: readonly string[];
}

export async function confirmEnrollment(
  context: TotpRequestContext,
  userId: string,
  code: string,
): Promise<ConfirmedEnrollment> {
  const confirmed = await confirmTotpEnrollment(totpDeps(context), context.db, { userId, code });
  context.log.audit({ operation: "totp.enabled", details: { userId } });
  return { recoveryCodes: confirmed.recoveryCodes };
}

export async function disable(
  context: TotpRequestContext,
  userId: string,
  password: string,
): Promise<void> {
  await disableTotp(context.db, { userId, password });
  context.log.audit({ operation: "totp.disabled", details: { userId } });
}

export function status(context: TotpRequestContext, userId: string): Promise<TotpStatus> {
  return totpStatus(context.db, userId);
}

/** `POST /verify`: the TOTP code proves the second factor; the session starts here. */
export async function finishVerify(
  context: TotpRequestContext,
  challengeId: string | null,
  code: string,
): Promise<TotpSessionUser> {
  const result = await verifyTotpLogin(totpDeps(context), { challengeId, code });
  const user = await issueSession(context, result.user.id);
  context.log.audit({ operation: "totp.verified", details: { userId: result.user.id } });
  return user;
}

/** `POST /recover`: a single-use recovery code stands in for the code generator. */
export async function finishRecover(
  context: TotpRequestContext,
  challengeId: string | null,
  code: string,
): Promise<TotpSessionUser> {
  const result = await recoverWithRecoveryCode(totpDeps(context), { challengeId, code });
  const user = await issueSession(context, result.user.id);
  context.log.audit({ operation: "totp.recovered", details: { userId: result.user.id } });
  return user;
}
