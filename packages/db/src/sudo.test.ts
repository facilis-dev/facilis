import { sql } from "drizzle-orm";
import { pgTable, text } from "drizzle-orm/pg-core";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { ServiceAccount } from "./service-account.ts";
import { createDb, type FacilisDb } from "./client.ts";
import { applyStatements } from "./migrator.ts";
import { ensureAppRole, runWithPolicyScope } from "./policy.ts";
import { runAsServiceAccount, runWithServiceAccount } from "./sudo.ts";
import {
  resetSudoAuditSink,
  setSudoAuditSink,
  SudoAuditUnavailableError,
  type SudoAuditEvent,
} from "./sudo-audit.ts";
import { TableAccessError } from "./table-guard.ts";

// Table objects for the guard tests: the guard follows the query builder's relations.
const documents = pgTable("documents", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
});

const OWNER_A = "11111111-1111-1111-1111-111111111111";
const OWNER_B = "22222222-2222-2222-2222-222222222222";

/** The deployment's elevation identity: a user row with roles, never a Postgres role. */
const ACCOUNT: ServiceAccount = {
  userId: OWNER_B,
  email: "system@facilis.invalid",
  roles: ["admin"],
  permissions: ["reports:read"],
};
const PLAIN_ACCOUNT: ServiceAccount = { ...ACCOUNT, roles: ["user"], permissions: [] };

const IDENTITY_SQL = sql.raw(
  "select current_user as role, current_setting('app.user_id', true) as user_id, " +
    "current_setting('app.roles', true) as roles, current_setting('app.sudo_id', true) as sudo_id",
);

let db: FacilisDb;
let audit: SudoAuditEvent[];

function captureAudit(): void {
  audit = [];
  setSudoAuditSink((event) => audit.push(event));
}

describe("audited sudo: a service-account impersonation", () => {
  beforeAll(async () => {
    db = await createDb();
    await applyStatements(db, [
      "CREATE TABLE documents (id text PRIMARY KEY, owner_id text NOT NULL)",
      "ALTER TABLE documents ENABLE ROW LEVEL SECURITY",
      "CREATE POLICY owner_isolation ON documents FOR ALL USING " +
        "(owner_id = nullif(current_setting('app.user_id', true), ''))",
      `INSERT INTO documents (id, owner_id) VALUES ('a-1', '${OWNER_A}'), ('b-1', '${OWNER_B}')`,
      // A policy that reads app.roles: the elevation's power, and the proof that a policy
      // which ignores roles gains nothing from being elevated.
      "CREATE TABLE reports (id text PRIMARY KEY)",
      "ALTER TABLE reports ENABLE ROW LEVEL SECURITY",
      "CREATE POLICY admin_read ON reports FOR ALL USING " +
        "(nullif(current_setting('app.roles', true), '')::jsonb ? 'admin')",
      "INSERT INTO reports (id) VALUES ('r-1')",
    ]);
    await ensureAppRole(db);
  }, 30_000);

  afterEach(() => {
    resetSudoAuditSink();
  });

  it("keeps facilis_app as the connection identity and points the GUCs at the account", async () => {
    const inside = await runWithPolicyScope(db, { userId: OWNER_A, roles: ["user"] }, (tx) =>
      runWithServiceAccount(tx, { account: ACCOUNT, sudoId: "sudo-1" }, async (elevated) => {
        const identity = await elevated.execute(IDENTITY_SQL);
        const rows = await elevated.execute(sql.raw("select id from documents order by id"));
        await elevated.execute(
          sql.raw(`insert into documents (id, owner_id) values ('c-1', '${OWNER_B}')`),
        );
        return { identity: identity.rows[0], rows: rows.rows };
      }),
    );

    expect(inside.identity).toEqual({
      role: "facilis_app",
      user_id: OWNER_B,
      roles: '["admin"]',
      sudo_id: "sudo-1",
    });
    // RLS is not bypassed: the account sees the rows its own identity is allowed to see.
    expect(inside.rows).toEqual([{ id: "b-1" }]);
  });

  it("restores the caller's identity and clears app.sudo_id on success", async () => {
    const after = await runWithPolicyScope(db, { userId: OWNER_A, roles: ["user"] }, async (tx) => {
      await runWithServiceAccount(tx, { account: ACCOUNT, sudoId: "sudo-2" }, (elevated) =>
        elevated.execute(sql.raw("select 1")),
      );
      const identity = await tx.execute(IDENTITY_SQL);
      return identity.rows[0];
    });

    expect(after).toEqual({
      role: "facilis_app",
      user_id: OWNER_A,
      roles: '["user"]',
      sudo_id: "",
    });
  });

  it("restores the identity and rolls the write back when the callback throws", async () => {
    const after = await runWithPolicyScope(db, { userId: OWNER_A, roles: ["user"] }, async (tx) => {
      await expect(
        runWithServiceAccount(tx, { account: ACCOUNT, sudoId: "sudo-3" }, async (elevated) => {
          await elevated.execute(
            sql.raw(`insert into documents (id, owner_id) values ('d-1', '${OWNER_B}')`),
          );
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");
      const identity = await tx.execute(IDENTITY_SQL);
      return identity.rows[0];
    });

    expect(after).toEqual({
      role: "facilis_app",
      user_id: OWNER_A,
      roles: '["user"]',
      sudo_id: "",
    });
    const rows = await db.db.execute(sql.raw("select id from documents where id = 'd-1'"));
    expect(rows.rows).toHaveLength(0);
  });

  it("grants exactly what the account's roles grant in the policies", async () => {
    const read = (account: ServiceAccount) =>
      runWithPolicyScope(db, { userId: OWNER_A, roles: ["user"] }, (tx) =>
        runWithServiceAccount(tx, { account, sudoId: "sudo-4" }, (elevated) =>
          elevated.execute(sql.raw("select id from reports")),
        ),
      );

    // "admin" satisfies the role policy; "user" does not, and the elevation does not invent it.
    await expect(read(ACCOUNT)).resolves.toMatchObject({ rows: [{ id: "r-1" }] });
    await expect(read(PLAIN_ACCOUNT)).resolves.toMatchObject({ rows: [] });
  });

  it("rejects a malformed account before opening the savepoint", async () => {
    await expect(
      db.db.transaction((tx) =>
        runWithServiceAccount(tx, { account: { ...ACCOUNT, userId: "" }, sudoId: "x" }, () =>
          Promise.resolve(null),
        ),
      ),
    ).rejects.toThrow(/sudo_invalid_account/);
  });
});

describe("runAsServiceAccount: the job/CLI counterpart", () => {
  beforeAll(() => {
    captureAudit();
  });

  afterAll(async () => {
    await db.close();
  });

  afterEach(() => {
    resetSudoAuditSink();
  });

  it("audits started/succeeded with the account identity and the observed tables", async () => {
    captureAudit();
    const rows = await runAsServiceAccount(
      db,
      {
        account: ACCOUNT,
        actor: "system:job:reindex",
        operation: "jobs:reindex",
        reason: "test",
        dbTables: ["documents"],
      },
      (elevated) => elevated.select({ id: documents.id }).from(documents),
    );

    // The suite shares one database: the earlier tests wrote through the same account.
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining(["a-1", "b-1"]));
    expect(audit.map((event) => event.event)).toEqual(["started", "succeeded"]);
    expect(audit[0]).toMatchObject({
      actor: "system:job:reindex",
      serviceUserId: OWNER_B,
      roles: ["admin"],
      tables: ["documents"],
    });
    expect(audit[1]).toMatchObject({ outcome: "succeeded", observedTables: ["documents"] });
  });

  it("refuses to run when the audit sink is not writable, before any query", async () => {
    let ran = false;
    setSudoAuditSink(() => {
      throw new Error("sink down");
    });
    await expect(
      runAsServiceAccount(
        db,
        {
          account: ACCOUNT,
          actor: "system:job:reindex",
          operation: "jobs:reindex",
          reason: "test",
          dbTables: ["documents"],
        },
        () => {
          ran = true;
          return Promise.resolve(null);
        },
      ),
    ).rejects.toBeInstanceOf(SudoAuditUnavailableError);
    expect(ran).toBe(false);
  });

  it("fails closed on an undeclared relation and audits the canonical code", async () => {
    captureAudit();
    await expect(
      runAsServiceAccount(
        db,
        {
          account: ACCOUNT,
          actor: "system:job:reindex",
          operation: "jobs:reindex",
          reason: "test",
          dbTables: ["reports"],
        },
        (elevated) => elevated.select({ id: documents.id }).from(documents),
      ),
    ).rejects.toBeInstanceOf(TableAccessError);
    expect(audit.map((event) => event.event)).toEqual(["started", "failed"]);
    expect(audit[1]).toMatchObject({ outcome: "failed", errorCode: "table_not_declared" });
  });

  it("accepts an empty declaration and still audits the run", async () => {
    captureAudit();
    await runAsServiceAccount(
      db,
      {
        account: ACCOUNT,
        actor: "system:job:no-tables",
        operation: "jobs:no-tables",
        reason: "test",
        dbTables: [],
        rawSql: true,
      },
      (elevated) => elevated.execute(sql.raw("select 1")),
    );
    expect(audit.map((event) => event.event)).toEqual(["started", "succeeded"]);
    expect(audit[1]).toMatchObject({ observedTables: [] });
  });
});
