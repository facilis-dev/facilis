import { join } from "node:path";

import { applyStatements, applyViews, ensureAppRole, type FacilisDb } from "@facilis.dev/db";
import { parseSchemaApprovals, SCHEMA_APPROVALS_PATH } from "@facilis.dev/core";
import {
  ensureIdentityFunctions,
  resolveServiceAccounts,
  seedStatements,
  ServiceAccountError,
  type ResolvedServiceAccounts,
} from "@facilis.dev/auth";
import type { FacilisConfig, ManifestWarning } from "@facilis.dev/core";
import { projectRoot } from "#facilis/config";
import dbViewModules from "#facilis/db-views";

import { toAuthConfig } from "./config.ts";
import { reconcileDeclaredSchema } from "./schema-reconcile.ts";
import { readTextFile } from "./project-files.ts";

/**
 * Dev-only database bootstrap: declared schema -> seed -> app role -> views
 * (D-052/D-097/D-193). Split from `bootstrap.ts` to keep both modules under the
 * file-length limit; a Postgres target skips this module entirely, because the deploy step
 * owns DDL. It also hosts the shared boot step that resolves the service accounts, which
 * runs for every driver after the db exists.
 */
export async function bootstrapDevelopmentDatabase(
  db: FacilisDb,
  projectConfig: FacilisConfig,
  warnings: ManifestWarning[],
  tenantId: string,
): Promise<void> {
  // Order mandated by the Lead: declared schema -> seed (roles/role_permissions) -> app role.
  // D-193: the declared schema is the source of truth in dev; the reconcile creates what
  // db/schema.ts added since, and never drops anything the user did not confirm.
  try {
    const approvals = await readTextFile(join(projectRoot, SCHEMA_APPROVALS_PATH));
    await reconcileDeclaredSchema(
      db,
      approvals === null ? [] : parseSchemaApprovals(approvals),
      warnings,
    );
  } catch (error) {
    warnings.push(
      warning("schema_reconcile_failed", `Schema reconcile failed: ${describe(error)}`),
    );
  }

  try {
    // The seed names the deployment tenant: users.tenant_id is NOT NULL and the release
    // artifact is applied outside a request scope (there is no app.tenant_id GUC here).
    await applyStatements(db, seedStatements(toAuthConfig(projectConfig.auth), tenantId));
  } catch (error) {
    warnings.push(warning("seed_failed", `Seeding roles/permissions failed: ${describe(error)}`));
  }

  try {
    await ensureAppRole(db);
  } catch (error) {
    warnings.push(
      warning("app_role_failed", `Could not provision the app role: ${describe(error)}`),
    );
  }

  // The definer surface the session middleware reads before a request has an identity
  // (D-20261212-authentication-reads-are-a-definer-surface). Ordering: after the reconcile (it
  // names the auth tables) and after ensureAppRole (the grant names facilis_app).
  try {
    await ensureIdentityFunctions(db);
  } catch (error) {
    warnings.push(
      warning(
        "identity_functions_failed",
        `Could not provision the authentication definer functions: ${describe(error)}`,
      ),
    );
  }

  // Views are code (D-097): create/replace them after the app role exists, because the
  // security_invoker view must be granted to that role. A broken view is a warning, never a
  // failed boot, and the endpoint returns the same failures on demand.
  if (dbViewModules.length === 0) return;
  try {
    const applied = await applyViews(db, dbViewModules, {
      permissions: projectConfig.auth.permissions,
    });
    for (const failure of applied.failed) {
      warnings.push(
        warning("view_failed", `View "${failure.name}" could not be created: ${failure.error}`),
      );
    }
  } catch (error) {
    warnings.push(warning("view_failed", `Views could not be applied: ${describe(error)}`));
  }
}

/**
 * Boot step: resolve the deployment's service accounts, the identities `ctx.sudo` and the
 * job executor impersonate (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role).
 *
 * Runs for every driver, after the seed in dev and after the deploy step in production. The
 * read goes through the authentication definer surface
 * (D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation), so it works before a
 * request has an identity and needs no policy scope. A failure is a manifest warning, never a
 * failed boot: without an account the elevation fails closed, so the app degrades to "no
 * escalation" instead of crashing.
 */
export async function resolveBootServiceAccounts(
  db: FacilisDb,
  projectConfig: FacilisConfig,
  warnings: ManifestWarning[],
): Promise<ResolvedServiceAccounts | null> {
  try {
    // The definer surface answers before a request has an identity, so the boot read works on
    // a runtime connection that is already facilis_app (D-20261212-authentication-reads-...).
    return await resolveServiceAccounts(db.db, toAuthConfig(projectConfig.auth));
  } catch (error) {
    if (error instanceof ServiceAccountError) {
      warnings.push(
        warning(
          "service_account_unavailable",
          `Service accounts are unavailable (${error.code}): ${error.message}`,
        ),
      );
      return null;
    }
    warnings.push(
      warning(
        "service_account_unavailable",
        `Could not resolve the service accounts: ${describe(error)}`,
      ),
    );
    return null;
  }
}

function warning(code: string, message: string): ManifestWarning {
  return { code, message };
}

export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
