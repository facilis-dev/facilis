/**
 * The framework's service accounts (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role):
 * ordinary `users` rows with `is_service = true` and normal `user_roles` rows, seeded by the
 * release artifact and resolved once at boot.
 *
 * They exist so the audited elevation has an identity to impersonate: the elevation points
 * the session GUCs at one of these rows, and the policies then decide. They carry no password,
 * no passkey and no recovery material, and every login path refuses them (the `is_service` rule
 * of D-142), so the only way to act as one is an audited `ctx.sudo`.
 */

import { sql } from "drizzle-orm";

import type { PolicyScopedDatabase, ServiceAccount } from "@facilis.dev/db";

import { expandRoles, type AuthConfig } from "./roles.ts";

/**
 * The single-tenant fallback tenant of a deployment (O-003). Mirrors `DEFAULT_TENANT_ID` in
 * `@facilis.dev/core`, which `@facilis.dev/auth` does not depend on: the seed has to name a
 * tenant because `users.tenant_id` is NOT NULL and the release artifact is applied outside a
 * request scope (there is no `app.tenant_id` GUC to fall back on).
 */
export const SINGLE_TENANT_ID = "00000000-0000-0000-0000-000000000000";

/** The role every service account carries: the elevation's power is this role's policies. */
export const SERVICE_ACCOUNT_ROLE = "admin";

/** Default emails; a project may override them in `facilis.config.ts` (`auth.serviceAccounts`). */
export const DEFAULT_SERVICE_ACCOUNT_EMAILS = {
  system: "system@facilis.invalid",
  jobs: "jobs@facilis.invalid",
} as const;

/**
 * What the resolution needs: a transaction that can run SQL. It must be **tenant-scoped**
 * (`runWithPolicyScope`), because production connects as `facilis_app` and the `users` policy
 * answers no rows without `app.tenant_id` (D-040/D-136).
 */
export type ServiceAccountReader = Pick<PolicyScopedDatabase, "execute">;

/** The accounts the framework ships; each is a distinct identity in the audit trail. */
export interface ResolvedServiceAccounts {
  readonly system: ServiceAccount;
  readonly jobs: ServiceAccount;
}

/** Why an account could not be resolved; the boot step turns it into a manifest warning. */
export type ServiceAccountErrorCode =
  "service_account_missing" | "service_account_not_service" | "service_account_without_roles";

/** Thrown by the boot resolution; never shown to a client. */
export class ServiceAccountError extends Error {
  readonly code: ServiceAccountErrorCode;

  constructor(code: ServiceAccountErrorCode, message: string) {
    super(message);
    this.name = "ServiceAccountError";
    this.code = code;
  }
}

/** The emails in force: the configured ones, defaulting per account. */
export function serviceAccountEmails(config: AuthConfig): { system: string; jobs: string } {
  return {
    system: config.serviceAccounts?.system ?? DEFAULT_SERVICE_ACCOUNT_EMAILS.system,
    jobs: config.serviceAccounts?.jobs ?? DEFAULT_SERVICE_ACCOUNT_EMAILS.jobs,
  };
}

/** Resolves both framework accounts, or throws the first failure: the boot step reports it. */
export async function resolveServiceAccounts(
  db: ServiceAccountReader,
  config: AuthConfig,
): Promise<ResolvedServiceAccounts> {
  const emails = serviceAccountEmails(config);
  return {
    system: await resolveServiceAccount(db, emails.system, config),
    jobs: await resolveServiceAccount(db, emails.jobs, config),
  };
}

/**
 * Resolves one account by email: the row must exist, be a service account, and carry at
 * least one role. Anything else is a misconfigured deployment, and an elevation into it
 * would silently act as nobody.
 */
export async function resolveServiceAccount(
  db: ServiceAccountReader,
  email: string,
  config: AuthConfig,
): Promise<ServiceAccount> {
  const canonical = email.trim().toLowerCase();
  const result = await db.execute(sql`
    select u.id, u.email, u.is_service, u.tenant_id,
           coalesce(
             json_agg(ur.role order by ur.role) filter (where ur.role is not null),
             '[]'::json
           ) as roles
    from users u
    left join user_roles ur on ur.user_id = u.id
    where lower(u.email) = ${canonical}
    group by u.id, u.email, u.is_service, u.tenant_id
  `);
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (row === undefined) {
    throw new ServiceAccountError(
      "service_account_missing",
      "No user row for the service account " +
        canonical +
        ". Apply the release artifact's seed statements.",
    );
  }
  if (row["is_service"] !== true) {
    throw new ServiceAccountError(
      "service_account_not_service",
      "The user " + canonical + " exists but is not a service account (is_service = false).",
    );
  }
  const roles = readStringArray(row["roles"]);
  if (roles.length === 0) {
    throw new ServiceAccountError(
      "service_account_without_roles",
      "The service account " + canonical + " has no role, so no policy would grant it anything.",
    );
  }
  return {
    userId: String(row["id"]),
    email: String(row["email"]),
    roles,
    permissions: expandRoles(roles, config),
  };
}

/** PGlite returns json aggregates as arrays; a wire-text driver may return the JSON text. */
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
