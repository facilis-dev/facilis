/**
 * Typed client for the framework passkey surface (/api/auth/passkey/**, D-20261206).
 *
 * The server speaks codes and the browser prompt belongs to the library: every helper here
 * returns a discriminated result instead of throwing, so a page never has to translate raw
 * server text or tell a cancelled platform dialog apart from a real failure.
 */

import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@facilis.dev/auth/browser";
import { ApiError, api } from "./api.ts";

const PASSKEY_BASE = "/api/auth/passkey";

/** One registered credential as GET /credentials serializes it; an unnamed one has no label. */
export interface PasskeyCredential {
  id: string;
  label: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  transports: readonly string[] | null;
}

/**
 * The serialized account row a passkey login or recovery established. The client only treats a
 * successful response as "signed in": the session cookie, not this body, is the authority.
 */
export type PasskeySessionUser = Record<string, unknown>;

/**
 * Every call resolves to one of these: "ok" carries the value, "disabled" means the feature is
 * off (the UI hides itself), "cancelled" means the user dismissed the platform dialog (silent),
 * and "error" carries the catalogue key to show.
 */
export type PasskeyResult<T> =
  | { status: "ok"; value: T }
  | { status: "disabled" }
  | { status: "cancelled" }
  | { status: "error"; messageKey: string };

/** Server error code to catalogue key; unknown codes never leak the raw text. */
const ERROR_KEYS: Readonly<Record<string, string>> = {
  passkey_required: "auth.passkeys.errors.passkey_required",
  passkey_verification_failed: "auth.passkeys.errors.passkey_verification_failed",
  passkey_disabled: "auth.passkeys.errors.passkey_disabled",
  passkey_last_credential: "auth.passkeys.errors.passkey_last_credential",
  passkey_recovery_invalid: "auth.passkeys.errors.passkey_recovery_invalid",
  passkey_credential_exists: "auth.passkeys.errors.passkey_credential_exists",
  passkey_only_enabled: "auth.passkeys.errors.passkey_only_enabled",
  passkey_only_disabled: "auth.passkeys.errors.passkey_only_disabled",
  passkey_email_failed: "auth.passkeys.errors.email_failed",
  invalid_password: "auth.passkeys.errors.invalid_password",
  unauthorized: "errors.unauthorized",
  forbidden: "errors.forbidden",
  not_found: "errors.not_found",
  invalid_input: "errors.invalid_input",
  too_many_requests: "errors.too_many_requests",
  network_error: "errors.network_error",
};

/** Maps a passkey-related server code to its catalogue key, falling back to the generic one. */
export function passkeyErrorMessageKey(code: string): string {
  return ERROR_KEYS[code] ?? "errors.internal_error";
}

/**
 * True when the platform dialog was dismissed or aborted rather than failing: the spec maps a
 * user cancellation (and a timeout) to NotAllowedError/AbortError, and the library keeps the
 * DOMException name on its WebAuthnError.
 */
export function isPasskeyCancellation(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) return false;
  const { name } = error as { name: unknown };
  return name === "NotAllowedError" || name === "AbortError";
}

/** Whether this browser can create and use a platform passkey at all. */
export async function isPasskeySupported(): Promise<boolean> {
  if (!browserSupportsWebAuthn()) return false;
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

function unwrap<T, U>(result: PasskeyResult<T>, pick: (value: T) => U): PasskeyResult<U> {
  return result.status === "ok" ? { status: "ok", value: pick(result.value) } : result;
}

function failure(error: unknown, missingMeansDisabled = true): PasskeyResult<never> {
  if (error instanceof ApiError) {
    // The whole namespace answers 404 while the feature is disabled: signal "hide", not an
    // error. Credential-scoped calls opt out, because their 404 means "this row is gone".
    if (missingMeansDisabled && error.status === 404) return { status: "disabled" };
    return { status: "error", messageKey: passkeyErrorMessageKey(error.code) };
  }
  return { status: "error", messageKey: "errors.internal_error" };
}

export async function call<T>(
  path: string,
  init?: RequestInit,
  missingMeansDisabled = true,
): Promise<PasskeyResult<T>> {
  try {
    return { status: "ok", value: await api<T>(PASSKEY_BASE + path, init) };
  } catch (error) {
    return failure(error, missingMeansDisabled);
  }
}

export async function registrationOptions(
  path: string,
  init: RequestInit,
): Promise<PasskeyResult<PublicKeyCredentialCreationOptionsJSON>> {
  const result = await call<{ options: PublicKeyCredentialCreationOptionsJSON }>(path, init);
  return unwrap(result, (body) => body.options);
}

async function authenticationOptions(
  path: string,
  init: RequestInit,
): Promise<PasskeyResult<PublicKeyCredentialRequestOptionsJSON>> {
  const result = await call<{ options: PublicKeyCredentialRequestOptionsJSON }>(path, init);
  return unwrap(result, (body) => body.options);
}

export async function promptRegistration(
  options: PublicKeyCredentialCreationOptionsJSON,
): Promise<PasskeyResult<RegistrationResponseJSON>> {
  try {
    return { status: "ok", value: await startRegistration({ optionsJSON: options }) };
  } catch (error) {
    return isPasskeyCancellation(error) ? { status: "cancelled" } : failure(error);
  }
}

async function promptAuthentication(
  options: PublicKeyCredentialRequestOptionsJSON,
): Promise<PasskeyResult<AuthenticationResponseJSON>> {
  try {
    return { status: "ok", value: await startAuthentication({ optionsJSON: options }) };
  } catch (error) {
    return isPasskeyCancellation(error) ? { status: "cancelled" } : failure(error);
  }
}

/** Registers a new passkey for the signed-in user; the label is free text at most 64 chars. */
export async function registerPasskey(label?: string): Promise<PasskeyResult<PasskeyCredential>> {
  const options = await registrationOptions("/register/options", { method: "POST" });
  if (options.status !== "ok") return options;
  const registration = await promptRegistration(options.value);
  if (registration.status !== "ok") return registration;
  const body =
    label === undefined
      ? { response: registration.value }
      : { response: registration.value, label };
  const verified = await call<{ credential: PasskeyCredential }>("/register/verify", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return unwrap(verified, (response) => response.credential);
}

/** Signs in with a discoverable passkey; the response sets the session cookie. */
export async function loginWithPasskey(): Promise<PasskeyResult<PasskeySessionUser>> {
  const options = await authenticationOptions("/login/options", { method: "POST" });
  if (options.status !== "ok") return options;
  const authentication = await promptAuthentication(options.value);
  if (authentication.status !== "ok") return authentication;
  const verified = await call<{ user: PasskeySessionUser }>("/login/verify", {
    method: "POST",
    body: JSON.stringify({ response: authentication.value }),
  });
  return unwrap(verified, (response) => response.user);
}

/** The signed-in user's credentials, newest first as the server orders them. */
export async function listPasskeys(): Promise<PasskeyResult<PasskeyCredential[]>> {
  const result = await call<{ credentials: PasskeyCredential[] }>("/credentials");
  return unwrap(result, (body) => body.credentials);
}

export async function renamePasskey(
  id: string,
  label: string,
): Promise<PasskeyResult<PasskeyCredential>> {
  // A 404 here is a vanished credential, not a disabled feature: the section is already
  // visible, so the caller shows "not found" instead of hiding itself.
  const result = await call<{ credential: PasskeyCredential }>(
    "/credentials/" + encodeURIComponent(id),
    { method: "PATCH", body: JSON.stringify({ label }) },
    false,
  );
  return unwrap(result, (body) => body.credential);
}

export async function deletePasskey(id: string): Promise<PasskeyResult<void>> {
  const result = await call<{ ok: true }>(
    "/credentials/" + encodeURIComponent(id),
    { method: "DELETE" },
    false,
  );
  return unwrap(result, () => undefined);
}

/** Turns passkey-only sign-in on and returns the one-time recovery codes. */
export async function enablePasskeyOnly(password?: string): Promise<PasskeyResult<string[]>> {
  const body = password === undefined || password.length === 0 ? {} : { password };
  const result = await call<{ recoveryCodes: string[] }>("/only", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return unwrap(result, (response) => response.recoveryCodes);
}

/** Turns passkey-only sign-in off, proving the account with its password or a recovery code. */
export async function disablePasskeyOnly(input: {
  password?: string;
  recoveryCode?: string;
}): Promise<PasskeyResult<void>> {
  const body: { password?: string; recoveryCode?: string } = {};
  if (input.password !== undefined && input.password.length > 0) body.password = input.password;
  if (input.recoveryCode !== undefined && input.recoveryCode.length > 0) {
    body.recoveryCode = input.recoveryCode;
  }
  const result = await call<{ ok: true }>("/only/disable", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return unwrap(result, () => undefined);
}

/**
 * Break-glass recovery: a recovery code plus the email proves the account and starts the
 * registration of a replacement passkey. Verify the returned response with
 * verifyPasskeyRecovery() to actually sign in.
 */
export async function recoverWithPasskey(
  email: string,
  recoveryCode: string,
): Promise<PasskeyResult<RegistrationResponseJSON>> {
  const options = await registrationOptions("/recover/options", {
    method: "POST",
    body: JSON.stringify({ email, recoveryCode }),
  });
  if (options.status !== "ok") return options;
  return promptRegistration(options.value);
}

/** Completes the recovery registration and starts the session. */
export async function verifyPasskeyRecovery(
  response: RegistrationResponseJSON,
): Promise<PasskeyResult<PasskeySessionUser>> {
  const verified = await call<{ user: PasskeySessionUser }>("/recover/verify", {
    method: "POST",
    body: JSON.stringify({ response }),
  });
  return unwrap(verified, (body) => body.user);
}
