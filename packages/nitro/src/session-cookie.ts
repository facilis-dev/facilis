import { SESSION_COOKIE_NAME } from "@facilis.dev/auth";
import type { FacilisHandlerEvent } from "@facilis.dev/core";
import { deleteCookie, getCookie, setCookie, type H3Event } from "nitro/h3";

import { isProductionEnvironment } from "./runtime/env.ts";

/**
 * Session-cookie helpers for route handlers (contracts §4.4, D-038).
 *
 * h3 owns the cookie surface: `setCookie`/`deleteCookie` serialise the attributes and
 * write them to the EVENT's response headers, which is the only place a cookie is merged
 * into the response by this server (a `Set-Cookie` on a returned `Response` is dropped
 * in the in-VM Nitro dev path — D-038). They also APPEND rather than replace, so a cookie
 * another handler staged on the same response is not clobbered.
 *
 * The attribute set is the framework's, not the app's: every Facilis app that logs a user
 * in must emit the same `facilis_session` cookie (HttpOnly, Path=/, SameSite=Lax, Secure
 * in production), so apps call these helpers instead of h3's setters directly.
 */

const COOKIE_PATH = "/";
const MS_PER_SECOND = 1000;

export interface SessionCookieOptions {
  /** Session lifetime: the cookie must expire with the `sessions` row (config.auth.sessionDurationMs). */
  readonly ttlMs: number;
  /** `Secure` attribute; defaults to the fail-closed production check (D-146). */
  readonly secure?: boolean;
}

/**
 * Nitro hands handlers a real `H3Event`, but the route contract is core's structural
 * event: core, auth and db never import h3, so a handler can be reused by any Fetch
 * runtime (contracts §4.1). The cast is the one place that narrows back to the runtime.
 */
function h3Event(event: FacilisHandlerEvent): H3Event {
  if (event.res === undefined) {
    throw new Error(
      "facilis: the server event has no response headers to stage the session cookie on",
    );
  }
  return event as unknown as H3Event;
}

/** Sets `facilis_session` on the response of the current request. */
export function setSessionCookie(
  event: FacilisHandlerEvent,
  sessionId: string,
  options: SessionCookieOptions,
): void {
  setCookie(h3Event(event), SESSION_COOKIE_NAME, sessionId, {
    httpOnly: true,
    path: COOKIE_PATH,
    sameSite: "lax",
    secure: options.secure ?? isProductionEnvironment(),
    maxAge: Math.max(0, Math.floor(options.ttlMs / MS_PER_SECOND)),
  });
}

/** Expires `facilis_session` on the response of the current request (logout). */
export function clearSessionCookie(event: FacilisHandlerEvent): void {
  deleteCookie(h3Event(event), SESSION_COOKIE_NAME, { path: COOKIE_PATH });
}

/** Reads the session id from the request; `null` when the request carries no session. */
export function sessionIdFromRequest(event: FacilisHandlerEvent): string | null {
  const value = getCookie(event as unknown as H3Event, SESSION_COOKIE_NAME);
  return value === undefined || value.length === 0 ? null : value;
}

/**
 * Passkey challenge cookie (D-20261206-passkey-authentication §9).
 *
 * The value is the opaque id of the server-side row; the WebAuthn challenge itself never reaches
 * the browser as cookie state. Scoped to the namespace so it cannot leak to app routes, and
 * HttpOnly because no script needs it: the ceremony is driven by the framework endpoints.
 */
export const PASSKEY_CHALLENGE_COOKIE_NAME = "facilis_passkey_challenge";
const PASSKEY_CHALLENGE_PATH = "/api/auth/passkey";
// Matches PASSKEY_CHALLENGE_TTL_MS in @facilis.dev/auth: the row and the cookie expire together.
const PASSKEY_CHALLENGE_MAX_AGE_SECONDS = 300;

export interface PasskeyChallengeCookieOptions {
  /** `Secure` attribute; defaults to the fail-closed production check (D-146). */
  readonly secure?: boolean;
}

/** Sets the single-use challenge cookie for the next ceremony step. */
export function setPasskeyChallengeCookie(
  event: FacilisHandlerEvent,
  challengeId: string,
  options: PasskeyChallengeCookieOptions = {},
): void {
  setCookie(h3Event(event), PASSKEY_CHALLENGE_COOKIE_NAME, challengeId, {
    httpOnly: true,
    path: PASSKEY_CHALLENGE_PATH,
    sameSite: "lax",
    secure: options.secure ?? isProductionEnvironment(),
    maxAge: PASSKEY_CHALLENGE_MAX_AGE_SECONDS,
  });
}

/** Expires the challenge cookie; called once the attempt is consumed or has failed. */
export function clearPasskeyChallengeCookie(event: FacilisHandlerEvent): void {
  deleteCookie(h3Event(event), PASSKEY_CHALLENGE_COOKIE_NAME, { path: PASSKEY_CHALLENGE_PATH });
}

/** Reads the challenge id from the request; `null` when the request carries none. */
export function passkeyChallengeIdFromRequest(event: FacilisHandlerEvent): string | null {
  const value = getCookie(event as unknown as H3Event, PASSKEY_CHALLENGE_COOKIE_NAME);
  return value === undefined || value.length === 0 ? null : value;
}

/**
 * TOTP challenge cookie (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * The value is the random the server hashed into the challenge row; it never reaches the
 * browser as anything but an HttpOnly cookie, scoped to the TOTP namespace so it cannot leak
 * to app routes. The app login route sets it when a password login needs the second step, and
 * /verify or /recover clears it.
 */
export const TOTP_CHALLENGE_COOKIE_NAME = "facilis_totp_challenge";
const TOTP_CHALLENGE_PATH = "/api/auth/totp";
// Matches TOTP_CHALLENGE_TTL_MS in @facilis.dev/auth: the row and the cookie expire together.
const TOTP_CHALLENGE_MAX_AGE_SECONDS = 300;

export interface TotpChallengeCookieOptions {
  /** `Secure` attribute; defaults to the fail-closed production check (D-146). */
  readonly secure?: boolean;
}

/** Sets the single-use challenge cookie for the next step of the login. */
export function setTotpChallengeCookie(
  event: FacilisHandlerEvent,
  challengeId: string,
  options: TotpChallengeCookieOptions = {},
): void {
  setCookie(h3Event(event), TOTP_CHALLENGE_COOKIE_NAME, challengeId, {
    httpOnly: true,
    path: TOTP_CHALLENGE_PATH,
    sameSite: "lax",
    secure: options.secure ?? isProductionEnvironment(),
    maxAge: TOTP_CHALLENGE_MAX_AGE_SECONDS,
  });
}

/** Expires the challenge cookie; called once the attempt is consumed or has failed. */
export function clearTotpChallengeCookie(event: FacilisHandlerEvent): void {
  deleteCookie(h3Event(event), TOTP_CHALLENGE_COOKIE_NAME, { path: TOTP_CHALLENGE_PATH });
}

/** Reads the challenge value from the request; `null` when the request carries none. */
export function totpChallengeIdFromRequest(event: FacilisHandlerEvent): string | null {
  const value = getCookie(h3Event(event), TOTP_CHALLENGE_COOKIE_NAME);
  return value === undefined || value.length === 0 ? null : value;
}
