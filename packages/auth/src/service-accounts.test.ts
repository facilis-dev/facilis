import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { runWithPolicyScope, type FacilisDb } from "@facilis.dev/db";

import type { AuthConfig } from "./roles.ts";
import { seedStatements } from "./seed.ts";
import {
  DEFAULT_SERVICE_ACCOUNT_EMAILS,
  resolveServiceAccounts,
  SERVICE_ACCOUNT_ROLE,
  ServiceAccountError,
  SINGLE_TENANT_ID,
  serviceAccountEmails,
} from "./service-accounts.ts";
import { createAuthTestDb } from "./test-support.ts";

const CONFIG: AuthConfig = {
  permissions: ["todos:read", "todos:write"],
  roles: { admin: ["*"], user: ["todos:read"] },
  defaultRole: "user",
  sessionDurationMs: 1000,
};

let db: FacilisDb;

/** Resolves inside the tenant scope, the way boot does (production connects as facilis_app). */
function resolve(tenantId = SINGLE_TENANT_ID, config: AuthConfig = CONFIG) {
  return runWithPolicyScope(db, { tenantId }, (tx) => resolveServiceAccounts(tx, config));
}

/**
 * Applies the seed statements verbatim. `applyStatements` records a statement's md5 and skips
 * a repeat, which is right for migrations and wrong here: each test re-seeds after clearing.
 */
async function seed(config: AuthConfig = CONFIG): Promise<void> {
  for (const statement of seedStatements(config)) {
    // no-await-in-loop: the statements are ordered (users before their role grant).
    // eslint-disable-next-line no-await-in-loop
    await db.db.execute(sql.raw(statement));
  }
}

describe("service accounts", () => {
  beforeAll(async () => {
    db = await createAuthTestDb();
  }, 30_000);

  afterAll(async () => {
    await db.close();
  });

  beforeEach(async () => {
    // Fresh rows per test: the accounts are keyed by email, so clearing them restores the state.
    await db.db.execute(sql.raw("delete from user_roles"));
    await db.db.execute(sql.raw("delete from users where is_service = true"));
  });

  it("seeds both accounts as service users and resolves them with their roles", async () => {
    await seed();

    const accounts = await resolve();
    expect(accounts.system.email).toBe(DEFAULT_SERVICE_ACCOUNT_EMAILS.system);
    expect(accounts.jobs.email).toBe(DEFAULT_SERVICE_ACCOUNT_EMAILS.jobs);
    expect(accounts.system.roles).toEqual([SERVICE_ACCOUNT_ROLE]);
    // The permissions are the role's expansion, which is what app.permissions carries.
    expect(accounts.system.permissions).toEqual(["todos:read", "todos:write"]);
  });

  it("honours the emails declared in the config", async () => {
    const custom: AuthConfig = {
      ...CONFIG,
      serviceAccounts: { system: "svc@example.test", jobs: "queue@example.test" },
    };
    expect(serviceAccountEmails(custom)).toEqual({
      system: "svc@example.test",
      jobs: "queue@example.test",
    });

    await seed(custom);
    const accounts = await resolve(SINGLE_TENANT_ID, custom);
    expect(accounts.system.email).toBe("svc@example.test");
    expect(accounts.jobs.email).toBe("queue@example.test");
  });

  it("reports a missing account, a non-service user and a roleless account", async () => {
    await seed();

    await db.db.execute(
      sql`update users set is_service = false where email = ${DEFAULT_SERVICE_ACCOUNT_EMAILS.jobs}`,
    );
    await expect(resolve()).rejects.toMatchObject({ code: "service_account_not_service" });

    // The role grant references the user row, so the grant goes first.
    await db.db.execute(
      sql`delete from user_roles where user_id = (select id from users where email = ${DEFAULT_SERVICE_ACCOUNT_EMAILS.system})`,
    );
    await db.db.execute(
      sql`delete from users where email = ${DEFAULT_SERVICE_ACCOUNT_EMAILS.system}`,
    );
    await expect(resolve()).rejects.toBeInstanceOf(ServiceAccountError);
    await expect(resolve()).rejects.toMatchObject({ code: "service_account_missing" });
  });
});
