/**
 * The authentication definer surface (D-20261212-authentication-reads-are-a-definer-surface).
 *
 * A request has no identity until the session or the Bearer token has been resolved, but the
 * `users` policy requires one (`app.user_id`). Reading `sessions`, `users`, `user_roles`,
 * `api_clients` and `api_tokens` under RLS would therefore be impossible in exactly the moment
 * the middleware needs it, and elevating on every request would flood the audit trail with
 * infrastructure entries. These two narrowly scoped `SECURITY DEFINER` functions are the
 * exception: they take the already-hashed credential and return the one identity row it names,
 * never a table, never a filtered listing.
 *
 * `ensureIdentityFunctions` is idempotent provisioning (like `ensureAppRole`): dev boot runs it
 * after the schema reconcile and the app role, and the operator runs it once in production
 * (docs/POSTGRES.md §4). It must run after the tables exist and after `facilis_app` exists,
 * because the grants name both.
 */

import { sql } from "drizzle-orm";

import type { FacilisDb, PolicyScopedDatabase } from "@facilis.dev/db";

/** What the wrappers need: any policy-scoped client or the root one. */
export type IdentityReader = Pick<PolicyScopedDatabase, "execute">;

/** The identity row a credential resolves to; exactly what the middleware needs. */
export interface CredentialIdentity {
  readonly userId: string;
  readonly tenantId: string;
  readonly roles: readonly string[];
  readonly expiresAt: Date;
  readonly isService: boolean;
}

/** A service account resolved by its configured email (boot only). */
export interface ServiceAccountIdentity {
  readonly userId: string;
  readonly tenantId: string;
  readonly email: string;
  readonly roles: readonly string[];
  readonly isService: boolean;
}

/**
 * `public.facilis_session_identity(p_hash text)`: the user a live session hash names.
 *
 * Only `sessions.id = p_hash` and `expires_at > now()`; the roles are the account's
 * `user_roles` rows. `sessions.id` is the primary key, so at most one row is returned.
 */
const SESSION_IDENTITY_FUNCTION = `
create or replace function public.facilis_session_identity(p_hash text)
returns table (
  user_id uuid,
  tenant_id uuid,
  roles json,
  expires_at timestamptz,
  is_service boolean
)
language sql
security definer
stable
set search_path = pg_catalog, pg_temp
as $$
  select
    u.id as user_id,
    u.tenant_id,
    coalesce(
      json_agg(ur.role order by ur.role) filter (where ur.role is not null),
      '[]'::json
    ) as roles,
    s.expires_at,
    u.is_service
  from public.sessions s
  join public.users u on u.id = s.user_id
  left join public.user_roles ur on ur.user_id = u.id
  where s.id = p_hash and s.expires_at > now()
  group by u.id, u.tenant_id, s.expires_at, u.is_service
$$;
`;

/**
 * `public.facilis_token_identity(p_hash text)`: what `validateApiToken` resolves today — the
 * token hash names a token, its client and the client's fixed role, and the user the token was
 * issued for. A revoked token, a revoked client or an expired token yields no row.
 */
const TOKEN_IDENTITY_FUNCTION = `
create or replace function public.facilis_token_identity(p_hash text)
returns table (
  user_id uuid,
  tenant_id uuid,
  roles json,
  expires_at timestamptz,
  is_service boolean
)
language sql
security definer
stable
set search_path = pg_catalog, pg_temp
as $$
  select
    t.user_id,
    u.tenant_id,
    json_build_array(c.role) as roles,
    t.expires_at,
    u.is_service
  from public.api_tokens t
  join public.api_clients c on c.id = t.client_id
  join public.users u on u.id = t.user_id
  where t.token_hash = p_hash
    and t.revoked_at is null
    and c.revoked_at is null
    and t.expires_at > now()
$$;
`;

/**
 * `public.facilis_service_account_identity(p_email text)`: the boot resolver, the same surface
 * for the deployment's own identities. It returns only `is_service` rows by their configured
 * email, and no credential material; `resolveServiceAccounts` applies the rest of the checks.
 */
const SERVICE_ACCOUNT_IDENTITY_FUNCTION = `
create or replace function public.facilis_service_account_identity(p_email text)
returns table (
  user_id uuid,
  tenant_id uuid,
  email text,
  roles json,
  is_service boolean
)
language sql
security definer
stable
set search_path = pg_catalog, pg_temp
as $$
  select
    u.id as user_id,
    u.tenant_id,
    u.email,
    coalesce(
      json_agg(ur.role order by ur.role) filter (where ur.role is not null),
      '[]'::json
    ) as roles,
    u.is_service
  from public.users u
  left join public.user_roles ur on ur.user_id = u.id
  where lower(u.email) = lower(p_email)
  group by u.id, u.tenant_id, u.email, u.is_service
$$;
`;

/** The functions, by SQL signature, so the grants cannot drift from the definitions. */
const IDENTITY_FUNCTIONS = [
  ["public.facilis_session_identity(text)", SESSION_IDENTITY_FUNCTION],
  ["public.facilis_token_identity(text)", TOKEN_IDENTITY_FUNCTION],
  ["public.facilis_service_account_identity(text)", SERVICE_ACCOUNT_IDENTITY_FUNCTION],
] as const;

/**
 * Creates (or replaces) the definer functions and re-asserts their privileges: `PUBLIC` loses
 * every privilege and only `facilis_app` may execute them. Idempotent, so dev boot can run it
 * on every start and the operator can run it as the provisioning step.
 *
 * Ordering: after the schema reconcile (the functions name tables) and after `ensureAppRole`
 * (the grant names the role). Runs on the owner connection, never on `facilis_app`.
 */
export async function ensureIdentityFunctions(db: FacilisDb): Promise<void> {
  for (const [signature, definition] of IDENTITY_FUNCTIONS) {
    // no-await-in-loop: DDL on one connection must be applied in a stable order.
    // eslint-disable-next-line no-await-in-loop
    await db.db.execute(sql.raw(definition));
    // no-await-in-loop: the revoke must precede the grant on the same object.
    // eslint-disable-next-line no-await-in-loop
    await db.db.execute(sql.raw(`revoke all on function ${signature} from public`));
    // no-await-in-loop: grant last, so an interrupted run leaves the function closed.
    // eslint-disable-next-line no-await-in-loop
    await db.db.execute(sql.raw(`grant execute on function ${signature} to facilis_app`));
  }
}

/** The identity a live session hash names, or null for an unknown/expired/revoked one. */
export async function resolveSessionIdentity(
  db: IdentityReader,
  sessionHash: string,
): Promise<CredentialIdentity | null> {
  const result = await db.execute(
    sql`select user_id, tenant_id, roles, expires_at, is_service
        from public.facilis_session_identity(${sessionHash})`,
  );
  return readCredentialIdentity(result.rows[0]);
}

/** The identity a Bearer token hash names, or null when the token/client is dead. */
export async function resolveTokenIdentity(
  db: IdentityReader,
  tokenHash: string,
): Promise<CredentialIdentity | null> {
  const result = await db.execute(
    sql`select user_id, tenant_id, roles, expires_at, is_service
        from public.facilis_token_identity(${tokenHash})`,
  );
  return readCredentialIdentity(result.rows[0]);
}

/** The service account a configured email names; null when no row (or not a service user). */
export async function resolveServiceAccountIdentity(
  db: IdentityReader,
  email: string,
): Promise<ServiceAccountIdentity | null> {
  const result = await db.execute(
    sql`select user_id, tenant_id, email, roles, is_service
        from public.facilis_service_account_identity(${email})`,
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (row === undefined) return null;
  return {
    userId: readString(row["user_id"]),
    tenantId: readString(row["tenant_id"]),
    email: readString(row["email"]),
    roles: readStringArray(row["roles"]),
    isService: row["is_service"] === true,
  };
}

/** Shared row parser: a driver may hand timestamps back as Date or text. */
function readCredentialIdentity(
  row: Record<string, unknown> | undefined,
): CredentialIdentity | null {
  if (row === undefined) return null;
  const expiresAt = readDate(row["expires_at"]);
  if (expiresAt === null) return null;
  return {
    userId: readString(row["user_id"]),
    tenantId: readString(row["tenant_id"]),
    roles: readStringArray(row["roles"]),
    expiresAt,
    isService: row["is_service"] === true,
  };
}

function readString(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error("identity function returned an unexpected row shape");
  }
  return value;
}

function readDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

/** PGlite returns json aggregates as arrays; a wire-text driver may return JSON text. */
function readStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((entry) => String(entry));
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((entry) => String(entry));
    } catch {
      return [];
    }
  }
  return [];
}
