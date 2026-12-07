import { eq } from "drizzle-orm";
import {
  activatePasskeyOnly,
  createAuthenticationOptions,
  createRegistrationOptions,
  createSession,
  deletePasskeyCredential,
  disablePasskeyOnly,
  listPasskeyCredentials,
  loadPasskeyDescriptors,
  PasskeyError,
  renamePasskeyCredential,
  startPasskeyRecovery,
  summarizePasskeyCredential,
  users,
  verifyPasskeyLogin,
  verifyPasskeyRecovery,
  verifyPasskeyRegistration,
  type AuthenticationResponseJSON,
  type PasskeyCredentialSummary,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@facilis.dev/auth";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { setSessionCookie } from "../session-cookie.ts";
import { passkeyDeps, type PasskeyRequestContext } from "./passkeys-http.ts";

/**
 * Passkey orchestration between the framework route and @facilis.dev/auth
 * (D-20261206-passkey-authentication).
 *
 * Each endpoint is one function: the route resolves the path/method and the challenge cookie,
 * this layer builds the injected dependencies, calls the protocol and audits the account-level
 * events. Login and recovery create the session here, because the cookie must be staged on the
 * event response (D-038), never on a returned Response.
 */

export {
  PASSKEY_ROUTE_PREFIX,
  PASSKEY_ROUTE_TABLES,
  passkeyErrorResponse,
  passkeyJson,
  passkeyNotFound,
  passkeyUnauthorized,
  resolvePasskeyOrigin,
} from "./passkeys-http.ts";
export type { PasskeyRequestContext } from "./passkeys-http.ts";

export interface PasskeySessionUser {
  readonly id: string;
  readonly email: string;
}

async function loadSessionUser(
  db: PolicyScopedDatabase,
  userId: string,
): Promise<PasskeySessionUser> {
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const user = rows[0];
  if (user === undefined) throw new PasskeyError("passkey_user_not_found");
  return user;
}

/** Creates the session and stages its cookie on the event response (D-038). */
async function issueSession(
  context: PasskeyRequestContext,
  userId: string,
): Promise<PasskeySessionUser> {
  const user = await loadSessionUser(context.db, userId);
  const ttlMs = context.config.auth.sessionDurationMs;
  const session = await createSession(context.db, userId, { ttlMs });
  setSessionCookie(context.event, session.id, { ttlMs });
  return user;
}

export function listCredentials(
  context: PasskeyRequestContext,
  userId: string,
): Promise<PasskeyCredentialSummary[]> {
  return listPasskeyCredentials(context.db, userId);
}

export function renameCredential(
  context: PasskeyRequestContext,
  userId: string,
  credentialId: string,
  label: string,
): Promise<PasskeyCredentialSummary | null> {
  return renamePasskeyCredential(context.db, userId, credentialId, label);
}

/**
 * Deletes one credential and audits the removal. `false` is "not found"; the last-credential
 * guard throws `passkey_last_credential` (409).
 */
export async function deleteCredential(
  context: PasskeyRequestContext,
  userId: string,
  credentialId: string,
): Promise<boolean> {
  const deleted = await deletePasskeyCredential(context.db, userId, credentialId);
  if (deleted) context.log.audit({ operation: "passkey.removed", details: { userId } });
  return deleted;
}

export interface IssuedRegistrationOptions {
  readonly options: PublicKeyCredentialCreationOptionsJSON;
  readonly challengeId: string;
}

export async function startRegistration(
  context: PasskeyRequestContext,
  userId: string,
): Promise<IssuedRegistrationOptions> {
  const deps = passkeyDeps(context);
  const user = await loadSessionUser(deps.db, userId);
  const credentials = await loadPasskeyDescriptors(deps.db, userId);
  return createRegistrationOptions(deps, deps.db, {
    userId: user.id,
    email: user.email,
    purpose: "register",
    credentials,
  });
}

export interface RegistrationVerifyInput {
  readonly response: RegistrationResponseJSON;
  readonly label?: string;
}

export async function finishRegistration(
  context: PasskeyRequestContext,
  userId: string,
  challengeId: string | null,
  input: RegistrationVerifyInput,
): Promise<PasskeyCredentialSummary> {
  const deps = passkeyDeps(context);
  const credential = await verifyPasskeyRegistration(deps, deps.db, {
    userId,
    challengeId,
    response: input.response,
    ...(input.label === undefined ? {} : { label: input.label }),
  });
  context.log.audit({ operation: "passkey.registered", details: { userId } });
  return summarizePasskeyCredential(credential);
}

export interface IssuedLoginOptions {
  readonly options: PublicKeyCredentialRequestOptionsJSON;
  readonly challengeId: string;
}

export async function startLogin(context: PasskeyRequestContext): Promise<IssuedLoginOptions> {
  const deps = passkeyDeps(context);
  return createAuthenticationOptions(deps, deps.db);
}

export async function finishLogin(
  context: PasskeyRequestContext,
  challengeId: string | null,
  response: AuthenticationResponseJSON,
): Promise<PasskeySessionUser> {
  const deps = passkeyDeps(context);
  const result = await verifyPasskeyLogin(deps, { challengeId, response });
  return issueSession(context, result.user.id);
}

export interface RecoveryOptionsInput {
  readonly email: string;
  readonly recoveryCode: string;
}

export function startRecovery(
  context: PasskeyRequestContext,
  input: RecoveryOptionsInput,
): Promise<IssuedRegistrationOptions> {
  return startPasskeyRecovery(passkeyDeps(context), input);
}

export async function finishRecovery(
  context: PasskeyRequestContext,
  challengeId: string | null,
  input: RegistrationVerifyInput,
): Promise<PasskeySessionUser> {
  const deps = passkeyDeps(context);
  const recovered = await verifyPasskeyRecovery(deps, {
    challengeId,
    response: input.response,
    ...(input.label === undefined ? {} : { label: input.label }),
  });
  const user = await issueSession(context, recovered.user.id);
  context.log.audit({ operation: "passkey.recovered", details: { userId: recovered.user.id } });
  return user;
}

export async function enableOnly(
  context: PasskeyRequestContext,
  userId: string,
  password: string | undefined,
): Promise<readonly string[]> {
  const activated = await activatePasskeyOnly(context.db, {
    userId,
    ...(password === undefined ? {} : { password }),
  });
  context.log.audit({ operation: "passkey.only_enabled", details: { userId } });
  return activated.recoveryCodes;
}

export interface DisableOnlyInput {
  readonly password?: string;
  readonly recoveryCode?: string;
}

export async function disableOnly(
  context: PasskeyRequestContext,
  userId: string,
  input: DisableOnlyInput,
): Promise<void> {
  await disablePasskeyOnly(context.db, { userId, ...input });
  context.log.audit({ operation: "passkey.only_disabled", details: { userId } });
}
