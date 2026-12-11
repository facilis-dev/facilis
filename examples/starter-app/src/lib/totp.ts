/**
 * Typed client for the framework TOTP surface (/api/auth/totp/**),
 * D-20261211-totp-is-the-second-factor-for-password-logins.
 *
 * Same shape as the passkey client: every helper resolves to a discriminated result instead of
 * throwing, "disabled" means the feature answers 404 (the UI hides itself) and "error" carries
 * the catalogue key to show. The challenge cookie is HttpOnly, so the two anonymous calls rely
 * on the browser sending it with the same-origin fetch.
 */

import { ApiError, api } from "./api.ts";

const TOTP_BASE = "/api/auth/totp";

/** The account's second-factor state as GET /status serializes it. */
export interface TotpStatus {
  enabled: boolean;
  confirmedAt: string | null;
}

/** The pending secret and the URI the authenticator app scans or types. */
export interface TotpEnrollmentStart {
  secret: string;
  otpauthUri: string;
}

export type TotpResult<T> =
  { status: "ok"; value: T } | { status: "disabled" } | { status: "error"; messageKey: string };

/** Server error code to catalogue key; unknown codes never leak the raw text. */
const ERROR_KEYS: Readonly<Record<string, string>> = {
  totp_verification_failed: "auth.totp.errors.verification_failed",
  totp_recovery_invalid: "auth.totp.errors.recovery_invalid",
  totp_not_enrolled: "auth.totp.errors.not_enrolled",
  totp_already_enrolled: "auth.totp.errors.already_enrolled",
  totp_enrollment_required: "auth.totp.errors.enrollment_required",
  totp_passkey_only: "auth.totp.errors.passkey_only",
  totp_password_not_set: "auth.totp.errors.password_not_set",
  invalid_password: "auth.totp.errors.invalid_password",
  unauthorized: "errors.unauthorized",
  forbidden: "errors.forbidden",
  not_found: "errors.not_found",
  invalid_input: "errors.invalid_input",
  too_many_requests: "errors.too_many_requests",
  network_error: "errors.network_error",
};

/** Maps a TOTP-related server code to its catalogue key, falling back to the generic one. */
export function totpErrorMessageKey(code: string): string {
  return ERROR_KEYS[code] ?? "errors.internal_error";
}

/**
 * The login response asks for the second step instead of a session. Kept as a type guard so the
 * page cannot mistake an ordinary body for a challenge (or the other way round).
 */
export function isTotpChallenge(value: unknown): value is { mfa: "totp" } {
  return (
    typeof value === "object" &&
    value !== null &&
    "mfa" in value &&
    (value as { mfa: unknown }).mfa === "totp"
  );
}

/** Digits only, at most six: an authenticator code is never longer, so paste is safe. */
export function normalizeTotpCodeInput(value: string): string {
  return value.replace(/[^0-9]/g, "").slice(0, 6);
}

function failure(error: unknown, missingMeansDisabled = true): TotpResult<never> {
  if (error instanceof ApiError) {
    // The whole namespace answers 404 while the feature is disabled: signal "hide", not an
    // error. The anonymous steps opt out, because their 404 is a real rejection.
    if (missingMeansDisabled && error.status === 404) return { status: "disabled" };
    return { status: "error", messageKey: totpErrorMessageKey(error.code) };
  }
  return { status: "error", messageKey: "errors.internal_error" };
}

async function call<T>(
  path: string,
  init?: RequestInit,
  missingMeansDisabled = true,
): Promise<TotpResult<T>> {
  try {
    return { status: "ok", value: await api<T>(TOTP_BASE + path, init) };
  } catch (error) {
    return failure(error, missingMeansDisabled);
  }
}

/** Whether TOTP is on for this account; "disabled" means the deployment does not serve it. */
export function fetchTotpStatus(): Promise<TotpResult<TotpStatus>> {
  return call<TotpStatus>("/status");
}

/** Creates or replaces the unconfirmed secret shown during enrollment. */
export function startTotpEnrollment(): Promise<TotpResult<TotpEnrollmentStart>> {
  return call<TotpEnrollmentStart>("/enroll/start", { method: "POST" });
}

/** Proves the secret with one code and returns the one-time recovery codes. */
export async function confirmTotpEnrollment(code: string): Promise<TotpResult<readonly string[]>> {
  const result = await call<{ recoveryCodes: string[] }>("/enroll/confirm", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  return result.status === "ok" ? { status: "ok", value: result.value.recoveryCodes } : result;
}

/** Turns TOTP off after re-authenticating with the current password. */
export async function disableTotp(password: string): Promise<TotpResult<void>> {
  const result = await call<{ ok: true }>("/disable", {
    method: "POST",
    body: JSON.stringify({ password }),
  });
  return result.status === "ok" ? { status: "ok", value: undefined } : result;
}

/** The second step of a password login: consumes the challenge this tab started. */
export async function verifyTotpLogin(code: string): Promise<TotpResult<void>> {
  const result = await call<{ user: unknown }>(
    "/verify",
    {
      method: "POST",
      body: JSON.stringify({ code }),
    },
    false,
  );
  return result.status === "ok" ? { status: "ok", value: undefined } : result;
}

/** The fallback: one single-use recovery code instead of the six-digit code. */
export async function recoverTotpLogin(code: string): Promise<TotpResult<void>> {
  const result = await call<{ user: unknown }>(
    "/recover",
    {
      method: "POST",
      body: JSON.stringify({ code }),
    },
    false,
  );
  return result.status === "ok" ? { status: "ok", value: undefined } : result;
}
