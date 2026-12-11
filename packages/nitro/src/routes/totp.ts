import { fail, defineAuthorizedHandler, type AuthContext } from "@facilis.dev/core";

import { getBootstrap } from "../runtime/bootstrap.ts";
import { parseRequestUrl } from "../runtime/http.ts";
import {
  disableTotpSchema,
  enrollConfirmSchema,
  parseTotpBody,
  recoverTotpSchema,
  verifyTotpSchema,
} from "../runtime/totp-body.ts";
import {
  confirmEnrollment,
  disable,
  finishRecover,
  finishVerify,
  startEnrollment,
  status,
  TOTP_ROUTE_PREFIX,
  TOTP_ROUTE_TABLES,
  totpErrorResponse,
  totpJson,
  totpNotFound,
  totpUnauthorized,
  type TotpRequestContext,
} from "../runtime/totp.ts";
import { clearTotpChallengeCookie, totpChallengeIdFromRequest } from "../session-cookie.ts";

/**
 * The framework-owned TOTP namespace
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 *   POST /enroll/start    POST /enroll/confirm    POST /disable
 *   POST /verify          POST /recover           GET  /status
 *
 * One handler answers the whole namespace; the module registers it at /api/auth/totp/**. Every
 * response is JSON with cache-control: no-store and a { code } body on failure; the feature being
 * disabled and an unknown path/method are the same 404, like the passkey namespace. The two
 * anonymous steps (verify/recover) run before a session and are driven by the HttpOnly challenge
 * cookie the app login route sets.
 */

/** A malformed percent-encoding is caller input, not a server error: answer 404. */
function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** Splits /api/auth/totp/<a>[/<b>] into at most two decoded segments. */
function routeSegments(pathname: string): string[] | null {
  if (pathname !== TOTP_ROUTE_PREFIX && !pathname.startsWith(TOTP_ROUTE_PREFIX + "/")) {
    return null;
  }
  const rest = pathname.slice(TOTP_ROUTE_PREFIX.length).replace(/^\/+|\/+$/g, "");
  if (rest.length === 0) return [];
  const raw = rest.split("/");
  if (raw.length > 2 || raw.some((segment) => segment.length === 0)) return null;
  const decoded: string[] = [];
  for (const segment of raw) {
    const value = decodeSegment(segment);
    if (value === null) return null;
    decoded.push(value);
  }
  return decoded;
}

/**
 * The two anonymous steps: consume the cookie, then clear it whatever the outcome, so a failed
 * attempt cannot be replayed from the same tab. The account is not signed in until the step
 * succeeds, which is why nothing here reads ctx.auth.
 */
async function challengeStep(
  event: TotpRequestContext["event"],
  run: (challengeId: string | null) => Promise<Response>,
): Promise<Response> {
  const challengeId = totpChallengeIdFromRequest(event);
  try {
    return await run(challengeId);
  } finally {
    clearTotpChallengeCookie(event);
  }
}

async function dispatch(
  context: TotpRequestContext,
  auth: AuthContext | null,
  segments: readonly string[],
  method: string,
): Promise<Response> {
  const [first, second] = segments;

  if (segments.length === 2 && first === "enroll" && method === "POST") {
    if (auth === null) return totpUnauthorized();
    if (second === "start") {
      return totpJson(200, await startEnrollment(context, auth.userId));
    }
    if (second === "confirm") {
      const parsed = await parseTotpBody(context.event, enrollConfirmSchema);
      if (!parsed.ok) return parsed.response;
      return totpJson(200, {
        recoveryCodes: (await confirmEnrollment(context, auth.userId, parsed.value.code))
          .recoveryCodes,
      });
    }
    return totpNotFound();
  }

  if (segments.length === 1 && first === "disable" && method === "POST") {
    if (auth === null) return totpUnauthorized();
    const parsed = await parseTotpBody(context.event, disableTotpSchema);
    if (!parsed.ok) return parsed.response;
    await disable(context, auth.userId, parsed.value.password);
    return totpJson(200, { ok: true });
  }

  if (segments.length === 1 && first === "status" && method === "GET") {
    if (auth === null) return totpUnauthorized();
    return totpJson(200, await status(context, auth.userId));
  }

  if (segments.length === 1 && first === "verify" && method === "POST") {
    const parsed = await parseTotpBody(context.event, verifyTotpSchema);
    if (!parsed.ok) return parsed.response;
    return challengeStep(context.event, async (challengeId) =>
      totpJson(200, { user: await finishVerify(context, challengeId, parsed.value.code) }),
    );
  }

  if (segments.length === 1 && first === "recover" && method === "POST") {
    const parsed = await parseTotpBody(context.event, recoverTotpSchema);
    if (!parsed.ok) return parsed.response;
    return challengeStep(context.event, async (challengeId) =>
      totpJson(200, { user: await finishRecover(context, challengeId, parsed.value.code) }),
    );
  }

  return totpNotFound();
}

export default defineAuthorizedHandler(
  {
    permission: [],
    dbTables: [...TOTP_ROUTE_TABLES],
    // The steps are same-origin fetches from the app page: the generic CSRF gate applies,
    // unlike the SSO navigations that skip it.
    originCheck: "enforce",
    // Per path (the key carries method+path), so /verify and /recover are bounded at five
    // guesses a minute per client while a settings page still has room for its calls (D-152).
    rateLimit: { maxRequests: 5, windowMs: 60_000 },
    description:
      "Framework-owned TOTP (RFC 6238) endpoints: enrollment, status, disable, and the password-login second step.",
  },
  async (event, ctx) => {
    const state = await getBootstrap();
    const config = state.config;
    if (config === null) return fail("db_unavailable");
    // Disabled is indistinguishable from absent: the namespace does not advertise the feature.
    if (!config.auth.totp.enabled) return totpNotFound();

    const url = parseRequestUrl(event.req.url ?? TOTP_ROUTE_PREFIX);
    const segments = routeSegments(url.pathname);
    if (segments === null) return totpNotFound();

    const context: TotpRequestContext = {
      event,
      config,
      db: ctx.db,
      system: ctx.system,
      log: ctx.log,
    };
    try {
      return await dispatch(context, ctx.auth, segments, (event.req.method ?? "GET").toUpperCase());
    } catch (error) {
      return totpErrorResponse(error);
    }
  },
);
