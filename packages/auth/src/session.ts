import { eq } from "drizzle-orm";

import { runWithPolicyScope, type FacilisDb, type PolicyScopedDatabase } from "@facilis.dev/db";

import { touchApiToken } from "./api-clients.ts";
import { randomToken, sha256Hex } from "./crypto.ts";
import { resolveSessionIdentity, resolveTokenIdentity } from "./identity-functions.ts";
import { expandRoles, type AuthConfig, type AuthContext } from "./roles.ts";
import { sessions, users, type AuthUser, type SessionRow } from "./tables.ts";

/** Cookie name fixed by contract §4.4; HttpOnly/Path=/SameSite=Lax/Secure-in-prod. The cookie
 * carries the raw 32-byte token; the sessions row stores only its SHA-256 (D-144). */
export const SESSION_COOKIE_NAME = "facilis_session";

const DEFAULT_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;

export interface CreateSessionOptions {
  readonly ttlMs?: number;
}

export interface ValidatedSession {
  readonly user: AuthUser;
  readonly session: SessionRow;
}

/** Creates an opaque session row; callers set the cookie themselves (route blueprint). */
export async function createSession(
  db: PolicyScopedDatabase,
  userId: string,
  options: CreateSessionOptions = {},
): Promise<{ id: string; expiresAt: Date }> {
  // A service account exists only for machine credentials: minting a cookie session for one
  // would make it loggable in a browser, so refuse here even if a caller missed the flag.
  const serviceAccount = await db
    .select({ isService: users.isService })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (serviceAccount[0]?.isService === true) {
    throw new Error("createSession: service accounts cannot log in");
  }

  const id = randomToken(32);
  const expiresAt = new Date(Date.now() + (options.ttlMs ?? DEFAULT_SESSION_TTL_MS));
  // The row key is the SHA-256 of the cookie value: the raw id is the credential and never
  // reaches the database, so a SELECT on sessions (RLS-scoped, tenant-visible) cannot be
  // replayed as a session. The cookie keeps the raw value; lookups hash it again.
  await db.insert(sessions).values({ id: await sha256Hex(id), userId, expiresAt });
  return { id, expiresAt };
}

/**
 * Joins the session to its user; expired or unknown sessions yield null.
 *
 * This is the *authenticated* helper: the tightened `users` policy requires `app.user_id`, so
 * the caller's scope must carry an identity. The request middleware does NOT use it: before a
 * request has an identity it resolves the session through the definer surface
 * (`resolveSessionIdentity`, D-20261212-authentication-reads-are-a-definer-surface).
 */
export async function validateSession(
  db: PolicyScopedDatabase,
  sessionId: string,
): Promise<ValidatedSession | null> {
  // Rows hold sha256(cookie id): the caller passes the raw cookie and the lookup hashes it.
  const rows = await db
    .select({
      session: sessions,
      user: {
        id: users.id,
        email: users.email,
        tenantId: users.tenantId,
        createdAt: users.createdAt,
      },
      isService: users.isService,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.id, await sha256Hex(sessionId)))
    .limit(1);

  const found = rows[0];
  if (found === undefined) return null;
  // Defense in depth: a service account never validates a cookie session, even one inserted
  // before createSession started refusing them.
  if (found.isService) return null;
  if (found.session.expiresAt.getTime() <= Date.now()) return null;
  return { user: found.user, session: found.session };
}

/** Deletes a session row; deleting an unknown id is a no-op. */
export async function destroySession(db: PolicyScopedDatabase, sessionId: string): Promise<void> {
  // Deleting an unknown id stays a no-op; the stored key is the hash of the cookie value.
  await db.delete(sessions).where(eq(sessions.id, await sha256Hex(sessionId)));
}

/**
 * Structural event type: an H3/Nitro event satisfies it without importing h3 here.
 * `context` stays a plain record because h3's H3EventContext exposes unknown values
 * through an index signature; middleware writes `context.auth` (AuthContext | null).
 */
export type SessionEventContext = Record<string, unknown>;

export interface SessionEvent {
  context: SessionEventContext;
  req: { headers: { get(name: string): string | null } };
}

export interface SessionMiddlewareDeps {
  /** Database the middleware scopes; the runtime may connect as the facilis_app role. */
  readonly db: FacilisDb;
  readonly config: AuthConfig;
  /** The deployment's tenant; a session whose user row names another one is rejected (D-040). */
  readonly tenantId: string;
}

/**
 * Builds the `facilis-session` middleware handler. An `Authorization: Bearer` token wins
 * over the session cookie; otherwise it reads the cookie. Both credentials are resolved by
 * their hash through the definer surface (D-20261212-authentication-reads-are-a-definer-surface),
 * then expanded from config (SPEC §8.4.4) and attached to `context.auth` with the channel in
 * `via`; the request wrapper builds the policy scope from that identity.
 *
 * The middleware runs before a request has an identity, so it cannot read the auth tables
 * under RLS (the tightened `users` policy requires `app.user_id`). The definer functions return
 * exactly the resolved identity row, never a table: no per-request elevation, no per-request
 * audit entry (D-20261212-authentication-reads-are-a-definer-surface).
 */
export function sessionMiddleware(
  deps: SessionMiddlewareDeps,
): (event: SessionEvent) => Promise<void> {
  return async (event) => {
    const bearerToken = readBearerToken(event.req.headers.get("authorization"));
    if (bearerToken !== null) {
      // A bearer request never falls back to the cookie: the client chose token auth, so an
      // invalid token is anonymous rather than a browser session. The raw token is only ever
      // hashed here — it must never be logged or stored.
      event.context.auth = await resolveBearerAuth(deps, bearerToken);
      return;
    }

    const sessionId = readCookie(event.req.headers.get("cookie"), SESSION_COOKIE_NAME);
    if (sessionId === null) {
      event.context.auth = null;
      return;
    }

    const sessionHash = await sha256Hex(sessionId);
    const identity = await resolveSessionIdentity(deps.db.db, sessionHash);
    // The tenant is the deployment's, never the session's (D-040). The definer read is
    // tenant-blind by design, so this explicit comparison is the tenant boundary for the
    // lookup. A service account never validates a cookie session, even a hand-inserted row
    // (D-142).
    if (identity === null || identity.isService || identity.tenantId !== deps.tenantId) {
      event.context.auth = null;
      return;
    }

    // Only a valid session gets a hash: the audit trail correlates requests with a session
    // without ever storing the cookie value.
    event.context.auth = {
      userId: identity.userId,
      roles: identity.roles,
      permissions: expandRoles(identity.roles, deps.config),
      sessionHash,
      via: "session",
    };
  };
}

/** Resolves a Bearer token through the definer surface and stamps its usage. */
async function resolveBearerAuth(
  deps: SessionMiddlewareDeps,
  rawToken: string,
): Promise<AuthContext | null> {
  const tokenHash = await sha256Hex(rawToken);
  const identity = await resolveTokenIdentity(deps.db.db, tokenHash);
  // Same tenant boundary as the cookie path: the definer read is tenant-blind.
  if (identity === null || identity.tenantId !== deps.tenantId) return null;
  // Operator telemetry ("is this client still used?"), never an access log. It runs after the
  // identity is known because the api_tokens policy inherits the parent user row.
  await runWithPolicyScope(
    deps.db,
    { tenantId: identity.tenantId, userId: identity.userId, roles: identity.roles },
    (tx) => touchApiToken(tx, tokenHash),
  );
  return {
    userId: identity.userId,
    roles: identity.roles,
    permissions: expandRoles(identity.roles, deps.config),
    sessionHash: tokenHash,
    via: "bearer",
  };
}

/**
 * Extracts the token from an `Authorization: Bearer <token>` header. The scheme is
 * case-insensitive (RFC 7235) and the token is returned verbatim; an empty, absent or
 * malformed header yields null, i.e. "no bearer auth".
 */
export function readBearerToken(header: string | null): string | null {
  if (header === null || header.length === 0) return null;
  const match = /^Bearer[ \t]+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token === undefined || token.length === 0 ? null : token;
}

function readCookie(header: string | null, name: string): string | null {
  if (header === null || header.length === 0) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    return value.length === 0 ? null : value;
  }
  return null;
}
