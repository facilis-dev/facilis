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

/** Creates the session and stages its cookie on the event response (D-038). */
async function issueSession(context: TotpRequestContext, userId: string): Promise<TotpSessionUser> {
  const user = await loadSessionUser(context.db, userId);
  const ttlMs = context.config.auth.sessionDurationMs;
  const session = await createSession(context.db, userId, { ttlMs });
  setSessionCookie(context.event, session.id, { ttlMs });
  return user;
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
  await disableTotp(totpDeps(context), context.db, { userId, password });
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
