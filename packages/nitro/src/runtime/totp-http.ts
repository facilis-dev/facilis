import type {
  FacilisConfig,
  FacilisHandlerEvent,
  FacilisLogger,
  SudoHandler,
} from "@facilis.dev/core";
import { TotpError, totpErrorCode, type TotpDeps, type TotpErrorCode } from "@facilis.dev/auth";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

/**
 * The TOTP namespace's HTTP edge
 * (D-20261211-totp-is-the-second-factor-for-password-logins): request context, the response
 * envelope and the TotpError -> HTTP mapping. Split from the orchestration so both modules stay
 * under the production file limit.
 */

/** Every table the namespace can touch; must match the route's declared dbTables. */
export const TOTP_ROUTE_TABLES = [
  "users",
  "sessions",
  "auth_totp_credentials",
  "auth_totp_recovery_codes",
  "auth_totp_challenges",
] as const;

export const TOTP_ROUTE_PREFIX = "/api/auth/totp";

export interface TotpRequestContext {
  readonly event: FacilisHandlerEvent;
  readonly config: FacilisConfig;
  readonly db: PolicyScopedDatabase;
  /** The one audited elevation (D-20261212-...); it runs the pre-session challenge steps. */
  readonly sudo: SudoHandler;
  readonly log: FacilisLogger;
  /** Test seam: the challenge TTL and audit timestamps use this clock. */
  readonly now?: () => Date;
}

/** The injected protocol dependencies: the config slice, the db handles and the clock. */
export function totpDeps(context: TotpRequestContext): TotpDeps {
  return {
    config: context.config.auth.totp,
    db: context.db,
    // @facilis.dev/auth still names its elevation dependency `system`; ctx.sudo satisfies its
    // structural SystemRunner contract and is the adapter here.
    system: context.sudo,
    ...(context.now === undefined ? {} : { now: context.now }),
  };
}

/** The only response envelope of the namespace: a JSON body and no-store. */
export function totpJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

/** 404 { code: "not_found" }: the feature is disabled or the path/method is unknown. */
export function totpNotFound(): Response {
  return totpJson(404, { code: "not_found" });
}

/** 401 { code: "unauthorized" }: the endpoint requires a session. */
export function totpUnauthorized(): Response {
  return totpJson(401, { code: "unauthorized" });
}

interface HttpError {
  readonly status: number;
  readonly code: string;
}

/**
 * The contract's error surface. Challenge problems (missing, expired, already consumed) are all
 * totp_verification_failed to the client: the distinction would help an attacker more than a
 * user, exactly like the passkey namespace.
 */
const TOTP_HTTP_ERRORS: Readonly<Record<TotpErrorCode, HttpError>> = {
  totp_verification_failed: { status: 400, code: "totp_verification_failed" },
  totp_challenge_invalid: { status: 400, code: "totp_verification_failed" },
  totp_challenge_expired: { status: 400, code: "totp_verification_failed" },
  totp_not_enrolled: { status: 400, code: "totp_not_enrolled" },
  totp_already_enrolled: { status: 409, code: "totp_already_enrolled" },
  totp_recovery_invalid: { status: 400, code: "totp_recovery_invalid" },
  totp_enrollment_required: { status: 403, code: "totp_enrollment_required" },
  totp_password_not_set: { status: 409, code: "totp_password_not_set" },
  totp_passkey_only: { status: 409, code: "totp_passkey_only" },
  invalid_password: { status: 400, code: "invalid_password" },
  totp_user_not_found: { status: 401, code: "unauthorized" },
  totp_internal_error: { status: 500, code: "internal_error" },
};

/** Maps any thrown value to the contract response; the cause never reaches the client. */
export function totpErrorResponse(error: unknown): Response {
  const mapped = TOTP_HTTP_ERRORS[totpErrorCode(error)];
  return totpJson(mapped.status, { code: mapped.code });
}

/** Exported for tests: every TotpError code must have a mapping, or the route would 500. */
export function totpHttpStatus(code: TotpErrorCode): number {
  return TOTP_HTTP_ERRORS[code].status;
}

/** Re-exported so a caller can distinguish "this is a TOTP domain failure". */
export { TotpError };
