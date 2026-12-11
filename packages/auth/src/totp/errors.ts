/**
 * TOTP error codes (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * The list is closed on purpose: the route maps each code to one HTTP status and the client maps
 * each to one catalogue key, so a new failure mode has to be named here before it can reach a
 * browser. Challenge problems collapse into totp_verification_failed for the caller, exactly
 * like the passkey namespace, because a finer distinction only helps an attacker.
 */

export const TOTP_ERROR_CODES = [
  /** The code did not match the secret within the accepted step window. */
  "totp_verification_failed",
  /** The challenge cookie is absent, unknown, already consumed or bound to another account. */
  "totp_challenge_invalid",
  /** The challenge existed but its five minutes ran out. */
  "totp_challenge_expired",
  /** The account has no credential to confirm, disable or challenge against. */
  "totp_not_enrolled",
  /** Re-enrollment is refused while a confirmed credential exists (disable it first). */
  "totp_already_enrolled",
  /** The recovery code is unknown, belongs to another account or was already used. */
  "totp_recovery_invalid",
  /** The deployment policy requires a confirmed credential before a password login may finish. */
  "totp_enrollment_required",
  /** Disabling needs the password and this account has none. */
  "totp_password_not_set",
  /** Disabling needs the password and this is a passkey-only account (D-20261207 posture). */
  "totp_passkey_only",
  /** The re-authentication password did not verify. */
  "invalid_password",
  /** The challenge names an account that no longer exists. */
  "totp_user_not_found",
  /** Unexpected failure; the route answers 500 without leaking the cause. */
  "totp_internal_error",
] as const;

export type TotpErrorCode = (typeof TOTP_ERROR_CODES)[number];

/** Thrown inside the flow; the route maps it to a response code, never to its message. */
export class TotpError extends Error {
  readonly code: TotpErrorCode;

  constructor(code: TotpErrorCode, message?: string, options?: ErrorOptions) {
    super(message ?? code, options);
    this.name = "TotpError";
    this.code = code;
  }
}

export function isTotpError(error: unknown): error is TotpError {
  return error instanceof TotpError;
}

/** Normalises any thrown value to a safe code; an unexpected failure is internal. */
export function totpErrorCode(error: unknown): TotpErrorCode {
  return isTotpError(error) ? error.code : "totp_internal_error";
}
