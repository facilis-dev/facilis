import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  runWithPolicyScope,
  runWithServiceAccount,
  type FacilisDb,
  type PolicyScopedDatabase,
} from "@facilis.dev/db";

import { randomToken, sha256Hex } from "./crypto.ts";
import { normalizeEmail } from "./email.ts";
import {
  ensureIdentityFunctions,
  resolveServiceAccountIdentity,
  resolveSessionIdentity,
  resolveTokenIdentity,
} from "./identity-functions.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import type { AuthConfig } from "./roles.ts";
import { resolveServiceAccounts } from "./service-accounts.ts";
import { seedStatements } from "./seed.ts";
import { createSession } from "./session.ts";
import { apiClients, apiTokens, userRoles, users } from "./tables.ts";
import { createAuthTestDb } from "./test-support.ts";

/**
 * The authentication definer surface
 * (D-20261212-authentication-reads-are-a-definer-surface).
 *
 * Proves the contract of issue #340: a live hash resolves exactly one identity, the app role
 * may execute the functions and PUBLIC may not, an anonymous scope sees no users, and the
 * login/registration flows that read users before a session still work through the audited
 * elevation.
 */
const TENANT_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const PASSWORD = "correct horse battery";
const SYSTEM_EMAIL = "system@facilis.invalid";

const AUTH_CONFIG: AuthConfig = {
  permissions: ["todos:read"],
  roles: { admin: ["*"], user: ["todos:read"] },
  defaultRole: "user",
  sessionDurationMs: 1000 * 60 * 60,
};

let db: FacilisDb;
let userId: string;
let accessToken: string;
let clientRowId: string;

async function seed(): Promise<void> {
  for (const statement of seedStatements(AUTH_CONFIG, TENANT_ID)) {
    // no-await-in-loop: the seed is ordered (roles before the grants that reference them).
    // eslint-disable-next-line no-await-in-loop
    await db.db.execute(sql.raw(statement));
  }
}

beforeAll(async () => {
  db = await createAuthTestDb();
  await seed();

  const [user] = await db.db
    .insert(users)
    .values({
      email: "alice@example.com",
      tenantId: TENANT_ID,
      passwordHash: await hashPassword(PASSWORD),
    })
    .returning({ id: users.id });
  if (user === undefined) throw new Error("failed to insert the user fixture");
  userId = user.id;
  await db.db.insert(userRoles).values({ userId, role: "user" });

  const [client] = await db.db
    .insert(apiClients)
    .values({
      clientId: "fcli_" + randomToken(16),
      secretHash: await sha256Hex("fsec_" + randomToken(16)),
      name: "identity fixture",
      role: "admin",
      userId,
    })
    .returning({ id: apiClients.id });
  if (client === undefined) throw new Error("failed to insert the api client fixture");
  clientRowId = client.id;
  accessToken = "fat_" + randomToken(24);
  await db.db.insert(apiTokens).values({
    tokenHash: await sha256Hex(accessToken),
    clientId: clientRowId,
    userId,
    expiresAt: new Date(Date.now() + 60_000),
  });

  // A role that is neither the owner nor facilis_app: it proves PUBLIC lost the EXECUTE grant.
  await db.db.execute(sql.raw("create role facilis_outsider nologin"));
}, 30_000);

afterAll(async () => {
  await db.close();
});

/** Drizzle wraps pg errors, so the privilege message lives on the cause chain. */
async function expectPermissionDenied(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(
    () => null,
    (cause: unknown) => cause,
  );
  expect(error).not.toBeNull();
  const messages: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth += 1) {
    messages.push(current.message);
    current = current.cause;
  }
  expect(messages.join(" | ")).toMatch(/permission denied/i);
}

/** Runs a statement as a role that is neither the owner nor facilis_app. */
function asOutsider(query: (tx: PolicyScopedDatabase) => Promise<unknown>): Promise<unknown> {
  return db.db.transaction(async (tx) => {
    await tx.execute(sql.raw("set local role facilis_outsider"));
    return query(tx);
  });
}

describe("facilis_session_identity", () => {
  it("returns exactly one identity row for a live hash", async () => {
    const { id } = await createSession(db.db, userId);
    const identity = await resolveSessionIdentity(db.db, await sha256Hex(id));

    expect(identity).toEqual({
      userId,
      tenantId: TENANT_ID,
      roles: ["user"],
      expiresAt: expect.any(Date),
      isService: false,
    });
    expect(identity?.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("returns no row for an expired session or an unknown hash", async () => {
    const { id } = await createSession(db.db, userId, { ttlMs: -1 });
    await expect(resolveSessionIdentity(db.db, await sha256Hex(id))).resolves.toBeNull();
    await expect(resolveSessionIdentity(db.db, "not-a-real-hash")).resolves.toBeNull();
  });

  it("is executable by facilis_app and not by PUBLIC", async () => {
    const { id } = await createSession(db.db, userId);
    const hash = await sha256Hex(id);

    const scoped = await runWithPolicyScope(db, { tenantId: TENANT_ID, userId }, (tx) =>
      resolveSessionIdentity(tx, hash),
    );
    expect(scoped?.userId).toBe(userId);

    const grants = await db.db.execute(sql`
      select has_function_privilege(
        'facilis_app', 'public.facilis_session_identity(text)', 'EXECUTE'
      ) as app_may_execute,
      (select proacl::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'facilis_session_identity') as acl
    `);
    expect(grants.rows[0]).toMatchObject({ app_may_execute: true });
    // PUBLIC's grant would be rendered as the leading "=X/owner" entry, not "facilis_app=X/".
    expect(String(grants.rows[0]?.["acl"])).not.toMatch(/[,{]=X\//);

    await expectPermissionDenied(
      asOutsider((tx) => tx.execute(sql`select * from public.facilis_session_identity(${hash})`)),
    );
  });
});

describe("facilis_token_identity", () => {
  it("returns the token's user, tenant and client role", async () => {
    const identity = await resolveTokenIdentity(db.db, await sha256Hex(accessToken));
    expect(identity).toEqual({
      userId,
      tenantId: TENANT_ID,
      roles: ["admin"],
      expiresAt: expect.any(Date),
      isService: false,
    });
  });

  it("returns no row for a revoked token, a revoked client or an unknown hash", async () => {
    await expect(resolveTokenIdentity(db.db, "not-a-real-hash")).resolves.toBeNull();

    const revokedToken = "fat_" + randomToken(24);
    const [row] = await db.db
      .insert(apiTokens)
      .values({
        tokenHash: await sha256Hex(revokedToken),
        clientId: clientRowId,
        userId,
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date(),
      })
      .returning({ id: apiTokens.id });
    expect(row).toBeDefined();
    await expect(resolveTokenIdentity(db.db, await sha256Hex(revokedToken))).resolves.toBeNull();

    const [revokedClient] = await db.db
      .insert(apiClients)
      .values({
        clientId: "fcli_revoked_" + randomToken(8),
        secretHash: await sha256Hex("fsec_" + randomToken(16)),
        name: "revoked identity fixture",
        role: "admin",
        userId,
        revokedAt: new Date(),
      })
      .returning({ id: apiClients.id });
    if (revokedClient === undefined) throw new Error("failed to insert the revoked client fixture");
    const deadToken = "fat_" + randomToken(24);
    await db.db.insert(apiTokens).values({
      tokenHash: await sha256Hex(deadToken),
      clientId: revokedClient.id,
      userId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(resolveTokenIdentity(db.db, await sha256Hex(deadToken))).resolves.toBeNull();
  });

  it("is executable by facilis_app and not by PUBLIC", async () => {
    const hash = await sha256Hex(accessToken);
    await expectPermissionDenied(
      asOutsider((tx) => tx.execute(sql`select * from public.facilis_token_identity(${hash})`)),
    );
  });
});

function readUsers(scope: Parameters<typeof runWithPolicyScope>[1]): Promise<{ id: string }[]> {
  return runWithPolicyScope(db, scope, (tx) => tx.select({ id: users.id }).from(users));
}

describe("users policy versus the definer surface", () => {
  it("hides every user from an anonymous scope and shows them to an identified one", async () => {
    await expect(readUsers({ tenantId: TENANT_ID })).resolves.toEqual([]);
    const identified = await readUsers({ tenantId: TENANT_ID, userId });
    expect(identified.map((row) => row.id)).toContain(userId);
  });

  it("resolves the boot service accounts through the same surface, without a policy scope", async () => {
    const accounts = await resolveServiceAccounts(db.db, AUTH_CONFIG);
    expect(accounts.system.email).toBe(SYSTEM_EMAIL);
    expect(accounts.system.roles).toEqual(["admin"]);

    const identity = await resolveServiceAccountIdentity(db.db, "SYSTEM@facilis.invalid");
    expect(identity).toMatchObject({
      userId: accounts.system.userId,
      tenantId: TENANT_ID,
      isService: true,
    });
  });

  it("keeps login and registration working through the audited elevation", async () => {
    const accounts = await resolveServiceAccounts(db.db, AUTH_CONFIG);
    const elevated = <T>(fn: (client: PolicyScopedDatabase) => Promise<T>): Promise<T> =>
      runWithPolicyScope(db, { tenantId: TENANT_ID }, (tx) =>
        runWithServiceAccount(tx, { account: accounts.system, sudoId: "test-login" }, fn),
      );

    expect(await findUser(accounts.system, normalizeEmail("alice@example.com"))).toMatchObject({
      id: userId,
    });

    // Login: the account lookup and the session creation both run before an identity exists.
    const login = await elevated(async (client) => {
      const [found] = await client
        .select({ id: users.id, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.email, normalizeEmail("alice@example.com")))
        .limit(1);
      if (found === undefined) return null;
      if (!(await verifyPassword(found.passwordHash ?? "", PASSWORD))) return null;
      return createSession(client, found.id);
    });
    expect(login).not.toBeNull();
    if (login === null) throw new Error("unreachable");
    await expect(resolveSessionIdentity(db.db, await sha256Hex(login.id))).resolves.toMatchObject({
      userId,
      roles: ["user"],
    });

    // Registration: the duplicate probe and the insert share one elevation.
    const created = await elevated(async (client) => {
      const [existing] = await client
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, "new@example.com"))
        .limit(1);
      if (existing !== undefined) return "duplicate";
      const [row] = await client
        .insert(users)
        .values({ email: "new@example.com", passwordHash: await hashPassword(PASSWORD) })
        .returning({ id: users.id });
      if (row === undefined) return "failed";
      await client.insert(userRoles).values({ userId: row.id, role: "user" });
      return "created";
    });
    expect(created).toBe("created");
    await expect(
      runWithPolicyScope(db, { tenantId: TENANT_ID }, (tx) =>
        tx.select({ id: users.id }).from(users).where(eq(users.email, "new@example.com")),
      ),
    ).resolves.toEqual([]);
  });

  it("is idempotent: re-running ensureIdentityFunctions keeps the grants", async () => {
    await ensureIdentityFunctions(db);
    const identity = await resolveTokenIdentity(db.db, await sha256Hex(accessToken));
    expect(identity?.userId).toBe(userId);
  });
});

async function findUser(
  account: Awaited<ReturnType<typeof resolveServiceAccounts>>["system"],
  email: string,
): Promise<{ id: string } | null> {
  return runWithPolicyScope(db, { tenantId: TENANT_ID }, (tx) =>
    runWithServiceAccount(tx, { account, sudoId: "test-lookup" }, async (client) => {
      const rows = await client
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      return rows[0] ?? null;
    }),
  );
}
