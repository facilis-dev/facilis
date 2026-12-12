import type {
  FacilisConfig,
  FacilisHandlerEvent,
  FacilisLogger,
  FacilisRuntimeConfig,
  SudoHandler,
} from "@facilis.dev/core";
import {
  PasskeyError,
  passkeyErrorCode,
  type PasskeyDeps,
  type PasskeyErrorCode,
} from "@facilis.dev/auth";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { runtimeString } from "./runtime-values.ts";

/**
 * The passkey namespace's HTTP edge (D-20261206-passkey-authentication): request context, the
 * expected origin, the response envelope and the PasskeyError -> HTTP mapping. Split from the
 * orchestration so both modules stay under the production file limit.
 */

/** Every table a passkey ceremony can touch; must match the route's declared `dbTables`. */
export const PASSKEY_ROUTE_TABLES = [
  "users",
  "sessions",
  "auth_passkeys",
  "auth_passkey_challenges",
  "auth_passkey_recovery_codes",
  "auth_passkey_recovery_tokens",
] as const;

export const PASSKEY_ROUTE_PREFIX = "/api/auth/passkey";

/** A header/URL-derived origin is attacker-controlled: accept only a plain host[:port]. */
const HOST_PATTERN = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/;

export interface PasskeyRequestContext {
  readonly event: FacilisHandlerEvent;
  readonly config: FacilisConfig;
  readonly runtime: FacilisRuntimeConfig;
  readonly db: PolicyScopedDatabase;
  /** The one audited elevation (D-20261212-...); it runs the session-less ceremonies. */
  readonly sudo: SudoHandler;
  readonly log: FacilisLogger;
  /** Test seam: the challenge TTL and audit timestamps use this clock. */
  readonly now?: () => Date;
}

/**
 * The WebAuthn expected origin: `FACILIS_PUBLIC_ORIGIN` when set (its URL origin; a preview base
 * path is irrelevant to WebAuthn), otherwise the request origin. A deploy behind a proxy MUST
 * set the variable, exactly like the SSO callback URL does.
 */
export function resolvePasskeyOrigin(
  event: FacilisHandlerEvent,
  runtime: FacilisRuntimeConfig,
): string {
  const configured = runtimeString(runtime, "publicOrigin")?.trim();
  if (configured !== undefined && configured.length > 0) {
    let origin: URL;
    try {
      origin = new URL(configured);
    } catch (error) {
      throw new PasskeyError("passkey_misconfigured", "FACILIS_PUBLIC_ORIGIN is not a URL", {
        cause: error,
      });
    }
    if (origin.protocol !== "https:" && origin.protocol !== "http:") {
      throw new PasskeyError("passkey_misconfigured", "FACILIS_PUBLIC_ORIGIN must be http(s)");
    }
    return origin.origin;
  }

  const rawUrl = event.req.url;
  if (typeof rawUrl === "string") {
    try {
      return new URL(rawUrl).origin;
    } catch {
      // Nitro can hand a path-only URL to the handler; fall through to the Host header.
    }
  }
  const host = event.req.headers.get("host");
  if (host === null || !HOST_PATTERN.test(host)) {
    throw new PasskeyError("passkey_misconfigured", "cannot resolve the request origin");
  }
  const forwarded = event.req.headers.get("x-forwarded-proto");
  return `${forwarded === "https" ? "https" : "http"}://${host}`;
}

/** The injected protocol dependencies: config slice, resolved origin, db handles and clock. */
export function passkeyDeps(context: PasskeyRequestContext): PasskeyDeps {
  return {
    config: context.config.auth.passkeys,
    publicOrigin: resolvePasskeyOrigin(context.event, context.runtime),
    db: context.db,
    // @facilis.dev/auth still names its elevation dependency `system`; ctx.sudo satisfies its
    // structural SystemRunner contract and is the adapter here.
    system: context.sudo,
    ...(context.now === undefined ? {} : { now: context.now }),
  };
}

/** The only response envelope of the namespace: a JSON body and `no-store`. */
export function passkeyJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

/** `404 { code: "not_found" }`: the feature is disabled or the path/method is unknown. */
export function passkeyNotFound(): Response {
  return passkeyJson(404, { code: "not_found" });
}

/** `401 { code: "unauthorized" }`: the endpoint requires a session. */
export function passkeyUnauthorized(): Response {
  return passkeyJson(401, { code: "unauthorized" });
}

interface HttpError {
  readonly status: number;
  readonly code: string;
}

/**
 * The contract's error surface. Challenge problems (missing, expired, wrong user) are all
 * `passkey_verification_failed` to the client: the decision's table exposes no finer code, and
 * the distinction would help an attacker more than a user.
 */
const PASSKEY_HTTP_ERRORS: Readonly<Record<PasskeyErrorCode, HttpError>> = {
  passkey_challenge_invalid: { status: 400, code: "passkey_verification_failed" },
  passkey_challenge_expired: { status: 400, code: "passkey_verification_failed" },
  passkey_verification_failed: { status: 400, code: "passkey_verification_failed" },
  passkey_credential_unknown: { status: 400, code: "passkey_verification_failed" },
  passkey_credential_exists: { status: 409, code: "passkey_credential_exists" },
  passkey_last_credential: { status: 409, code: "passkey_last_credential" },
  passkey_recovery_invalid: { status: 400, code: "passkey_recovery_invalid" },
  passkey_email_failed: { status: 502, code: "passkey_email_failed" },
  passkey_only_enabled: { status: 409, code: "passkey_only_enabled" },
  passkey_only_disabled: { status: 409, code: "passkey_only_disabled" },
  passkey_required: { status: 400, code: "passkey_required" },
  invalid_password: { status: 400, code: "invalid_password" },
  passkey_user_not_found: { status: 401, code: "unauthorized" },
  passkey_misconfigured: { status: 500, code: "passkey_misconfigured" },
  passkey_internal_error: { status: 500, code: "internal_error" },
};

/** Maps any thrown value to the contract response; the cause never reaches the client. */
export function passkeyErrorResponse(error: unknown): Response {
  const mapped = PASSKEY_HTTP_ERRORS[passkeyErrorCode(error)];
  return passkeyJson(mapped.status, { code: mapped.code });
}
