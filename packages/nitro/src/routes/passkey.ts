import { fail, defineAuthorizedHandler, type AuthContext } from "@facilis.dev/core";

import { getBootstrap } from "../runtime/bootstrap.ts";
import { parseRequestUrl } from "../runtime/http.ts";
import {
  disablePasskeyOnlySchema,
  enablePasskeyOnlySchema,
  loginVerifySchema,
  parsePasskeyBody,
  recoverEmailOptionsSchema,
  recoverEmailSchema,
  recoverOptionsSchema,
  recoverVerifySchema,
  registerVerifySchema,
  renameCredentialSchema,
} from "../runtime/passkeys-body.ts";
import {
  deleteCredential,
  disableOnly,
  enableOnly,
  finishLogin,
  finishRecovery,
  finishRegistration,
  listCredentials,
  PASSKEY_ROUTE_PREFIX,
  publicPasskeyConfig,
  requestRecoveryEmail,
  startEmailRecovery,
  PASSKEY_ROUTE_TABLES,
  passkeyErrorResponse,
  passkeyJson,
  passkeyNotFound,
  passkeyUnauthorized,
  renameCredential,
  startLogin,
  startRecovery,
  startRegistration,
  type PasskeyRequestContext,
} from "../runtime/passkeys.ts";
import {
  clearPasskeyChallengeCookie,
  passkeyChallengeIdFromRequest,
  setPasskeyChallengeCookie,
} from "../session-cookie.ts";

/**
 * The framework-owned passkey namespace (D-20261206-passkey-authentication).
 *
 *   GET    /credentials        PATCH  /credentials/:id     DELETE /credentials/:id
 *   POST   /register/options   POST   /register/verify
 *   POST   /login/options      POST   /login/verify
 *   POST   /only               POST   /only/disable
 *   POST   /recover/options    POST   /recover/verify
 *   POST   /recover/email      POST   /recover/email/options
 *   GET    /config
 *
 * One handler answers the whole namespace; the Lead registers it at `/api/auth/passkey/**`.
 * Every response is JSON with `cache-control: no-store` and a `{ code }` body on failure; the
 * feature being disabled and an unknown path/method are the same 404. The origin gate is
 * ENFORCED: the two ceremony steps are same-origin fetches from the app's own page, unlike the
 * SSO navigations.
 */

/** A malformed percent-encoding is caller input, not a server error: answer 404. */
function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

/** Splits `/api/auth/passkey/<a>[/<b>[/<c>]]` into at most three decoded segments. */
function routeSegments(pathname: string): string[] | null {
  if (pathname !== PASSKEY_ROUTE_PREFIX && !pathname.startsWith(`${PASSKEY_ROUTE_PREFIX}/`)) {
    return null;
  }
  const rest = pathname.slice(PASSKEY_ROUTE_PREFIX.length).replace(/^\/+|\/+$/g, "");
  if (rest.length === 0) return [];
  const raw = rest.split("/");
  if (raw.length > 3 || raw.some((segment) => segment.length === 0)) return null;
  const decoded: string[] = [];
  for (const segment of raw) {
    const value = decodeSegment(segment);
    if (value === null) return null;
    decoded.push(value);
  }
  return decoded;
}

/** The register/recover verify step: consume the cookie, then clear it whatever the outcome. */
async function verifyCeremony(
  event: PasskeyRequestContext["event"],
  run: (challengeId: string | null) => Promise<Response>,
): Promise<Response> {
  const challengeId = passkeyChallengeIdFromRequest(event);
  try {
    return await run(challengeId);
  } finally {
    clearPasskeyChallengeCookie(event);
  }
}

async function dispatch(
  context: PasskeyRequestContext,
  auth: AuthContext | null,
  segments: readonly string[],
  method: string,
): Promise<Response> {
  const [first, second] = segments;

  if (segments.length === 1 && first === "credentials" && method === "GET") {
    if (auth === null) return passkeyUnauthorized();
    return passkeyJson(200, { credentials: await listCredentials(context, auth.userId) });
  }

  if (segments.length === 2 && first === "credentials" && second !== undefined) {
    if (auth === null) return passkeyUnauthorized();
    if (method === "PATCH") {
      const parsed = await parsePasskeyBody(context.event, renameCredentialSchema);
      if (!parsed.ok) return parsed.response;
      const credential = await renameCredential(context, auth.userId, second, parsed.value.label);
      if (credential === null) return passkeyNotFound();
      return passkeyJson(200, { credential });
    }
    if (method === "DELETE") {
      const deleted = await deleteCredential(context, auth.userId, second);
      return deleted ? passkeyJson(200, { ok: true }) : passkeyNotFound();
    }
    return passkeyNotFound();
  }

  if (first === "register" && segments.length === 2 && method === "POST") {
    if (auth === null) return passkeyUnauthorized();
    if (second === "options") {
      const issued = await startRegistration(context, auth.userId);
      setPasskeyChallengeCookie(context.event, issued.challengeId);
      return passkeyJson(200, { options: issued.options });
    }
    if (second === "verify") {
      const parsed = await parsePasskeyBody(context.event, registerVerifySchema);
      if (!parsed.ok) return parsed.response;
      return verifyCeremony(context.event, async (challengeId) =>
        passkeyJson(200, {
          credential: await finishRegistration(context, auth.userId, challengeId, parsed.value),
        }),
      );
    }
    return passkeyNotFound();
  }

  if (first === "login" && segments.length === 2 && method === "POST") {
    if (second === "options") {
      const issued = await startLogin(context);
      setPasskeyChallengeCookie(context.event, issued.challengeId);
      return passkeyJson(200, { options: issued.options });
    }
    if (second === "verify") {
      const parsed = await parsePasskeyBody(context.event, loginVerifySchema);
      if (!parsed.ok) return parsed.response;
      return verifyCeremony(context.event, async (challengeId) =>
        passkeyJson(200, {
          user: await finishLogin(context, challengeId, parsed.value.response),
        }),
      );
    }
    return passkeyNotFound();
  }

  if (first === "only" && segments.length === 1 && method === "POST") {
    if (auth === null) return passkeyUnauthorized();
    const parsed = await parsePasskeyBody(context.event, enablePasskeyOnlySchema);
    if (!parsed.ok) return parsed.response;
    const recoveryCodes = await enableOnly(context, auth.userId, parsed.value.password);
    return passkeyJson(200, { recoveryCodes });
  }

  if (first === "only" && second === "disable" && segments.length === 2 && method === "POST") {
    if (auth === null) return passkeyUnauthorized();
    const parsed = await parsePasskeyBody(context.event, disablePasskeyOnlySchema);
    if (!parsed.ok) return parsed.response;
    await disableOnly(context, auth.userId, parsed.value);
    return passkeyJson(200, { ok: true });
  }

  if (segments.length === 1 && first === "config" && method === "GET") {
    return passkeyJson(200, publicPasskeyConfig(context.config));
  }

  if (first === "recover" && second === "email") {
    // The whole channel is opt-in: disabled and absent are the same 404, like the feature.
    if (!context.config.auth.passkeys.emailRecovery) return passkeyNotFound();
    if (segments.length === 2 && method === "POST") {
      const parsed = await parsePasskeyBody(context.event, recoverEmailSchema);
      if (!parsed.ok) return parsed.response;
      return passkeyJson(202, await requestRecoveryEmail(context, parsed.value.email));
    }
    if (segments.length === 3 && segments[2] === "options" && method === "POST") {
      const parsed = await parsePasskeyBody(context.event, recoverEmailOptionsSchema);
      if (!parsed.ok) return parsed.response;
      const issued = await startEmailRecovery(context, parsed.value.token);
      setPasskeyChallengeCookie(context.event, issued.challengeId);
      return passkeyJson(200, { options: issued.options });
    }
    return passkeyNotFound();
  }

  if (first === "recover" && segments.length === 2 && method === "POST") {
    if (second === "options") {
      const parsed = await parsePasskeyBody(context.event, recoverOptionsSchema);
      if (!parsed.ok) return parsed.response;
      const issued = await startRecovery(context, parsed.value);
      setPasskeyChallengeCookie(context.event, issued.challengeId);
      return passkeyJson(200, { options: issued.options });
    }
    if (second === "verify") {
      const parsed = await parsePasskeyBody(context.event, recoverVerifySchema);
      if (!parsed.ok) return parsed.response;
      return verifyCeremony(context.event, async (challengeId) =>
        passkeyJson(200, {
          user: await finishRecovery(context, challengeId, parsed.value),
        }),
      );
    }
    return passkeyNotFound();
  }

  return passkeyNotFound();
}

export default defineAuthorizedHandler(
  {
    permission: [],
    dbTables: [...PASSKEY_ROUTE_TABLES],
    // The ceremony POSTs are same-origin fetches from the app page: the generic CSRF gate
    // applies, unlike the SSO navigations that skip it.
    originCheck: "enforce",
    description:
      "Framework-owned passkey (WebAuthn) endpoints: credentials, registration, login, passkey-only and recovery.",
  },
  async (event, ctx) => {
    const state = await getBootstrap();
    const config = state.config;
    if (config === null) return fail("db_unavailable");
    // Disabled is indistinguishable from absent: the namespace does not advertise the feature.
    if (!config.auth.passkeys.enabled) return passkeyNotFound();

    const url = parseRequestUrl(event.req.url ?? PASSKEY_ROUTE_PREFIX);
    const segments = routeSegments(url.pathname);
    if (segments === null) return passkeyNotFound();

    const context: PasskeyRequestContext = {
      event,
      config,
      runtime: ctx.runtime,
      db: ctx.db,
      system: ctx.system,
      log: ctx.log,
    };
    try {
      return await dispatch(context, ctx.auth, segments, (event.req.method ?? "GET").toUpperCase());
    } catch (error) {
      return passkeyErrorResponse(error);
    }
  },
);
