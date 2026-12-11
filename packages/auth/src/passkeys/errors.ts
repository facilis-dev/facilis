/**
 * Safe machine codes for the passkey namespace (D-20261206-passkey-authentication).
 *
 * The HTTP layer exposes only the codes the decision's contract lists (plus the feature-disabled
 * `not_found` and a 500 for a broken relying party); every other code here is internal and is
 * folded into a contract code before it reaches the client. A library message, a challenge or a
 * credential never leaves the server.
 */

export const PASSKEY_ERROR_CODES = [
  /** No challenge cookie, an unknown row or one issued for another purpose. */
  "passkey_challenge_invalid",
  /** The single-use row was consumed after its five-minute TTL. */
  "passkey_challenge_expired",
  /** The library refused the registration/assertion (origin, RP ID, signature, flags). */
  "passkey_verification_failed",
  /** This authenticator is already registered for the account (or for another one). */
  "passkey_credential_exists",
  /** The assertion names a credential this deployment does not know. */
  "passkey_credential_unknown",
  /** Deleting it would leave the account without any passkey. */
  "passkey_last_credential",
  /** Unknown, already-used or malformed recovery code or email link; never revealed which. */
  "passkey_recovery_invalid",
  /** The deployment's email webhook refused or could not be reached (D-20261207). */
  "passkey_email_failed",
  /** The account is already passkey-only. */
  "passkey_only_enabled",
  /** The account is not passkey-only. */
  "passkey_only_disabled",
  /** A passkey must exist before the account can drop its password. */
  "passkey_required",
  /** The password the caller presented does not verify. */
  "invalid_password",
  /** The session's user row disappeared between the request and the write. */
  "passkey_user_not_found",
  /** The relying party cannot be resolved (bad publicOrigin, rpId not a parent of the host). */
  "passkey_misconfigured",
  /** Unexpected failure; the route answers 500 without leaking the cause. */
  "passkey_internal_error",
] as const;

export type PasskeyErrorCode = (typeof PASSKEY_ERROR_CODES)[number];

/** Thrown inside the flow; the route maps it to a response code, never to its message. */
export class PasskeyError extends Error {
  readonly code: PasskeyErrorCode;

  constructor(code: PasskeyErrorCode, message?: string, options?: ErrorOptions) {
    super(message ?? code, options);
    this.name = "PasskeyError";
    this.code = code;
  }
}

export function isPasskeyError(error: unknown): error is PasskeyError {
  return error instanceof PasskeyError;
}

/** Normalises any thrown value to a safe code; an unexpected failure is internal. */
export function passkeyErrorCode(error: unknown): PasskeyErrorCode {
  return isPasskeyError(error) ? error.code : "passkey_internal_error";
}
