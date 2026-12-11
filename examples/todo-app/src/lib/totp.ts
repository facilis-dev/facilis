/**
 * The TOTP second-step client (/api/auth/totp/**,
 * D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * This template has no account-settings surface, so it only needs the two anonymous steps and
 * the type guard the login page uses. The challenge cookie is HttpOnly and same-origin, so the
 * browser attaches it to these calls without the page ever reading it.
 */

import { ApiError, api } from "./api.ts";

const TOTP_BASE = "/api/auth/totp";

export type TotpResult<T> = { status: "ok"; value: T } | { status: "error"; messageKey: string };

/** Server error code to catalogue key; unknown codes never leak the raw text. */
const ERROR_KEYS: Readonly<Record<string, string>> = {
  totp_verification_failed: "auth.totp.errors.verification_failed",
  totp_recovery_invalid: "auth.totp.errors.recovery_invalid",
  totp_not_enrolled: "auth.totp.errors.not_enrolled",
  totp_enrollment_required: "auth.totp.errors.enrollment_required",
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

/** The login response asks for the second step instead of a session. */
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

async function call<T>(path: string, code: string): Promise<TotpResult<T>> {
  try {
    const value = await api<T>(TOTP_BASE + path, {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    return { status: "ok", value };
  } catch (error) {
    if (error instanceof ApiError) {
      return { status: "error", messageKey: totpErrorMessageKey(error.code) };
    }
    return { status: "error", messageKey: "errors.internal_error" };
  }
}

/** The second step of a password login: consumes the challenge this tab started. */
export function verifyTotpLogin(code: string): Promise<TotpResult<unknown>> {
  return call<unknown>("/verify", code);
}

/** The fallback: one single-use recovery code instead of the six-digit code. */
export function recoverTotpLogin(code: string): Promise<TotpResult<unknown>> {
  return call<unknown>("/recover", code);
}
