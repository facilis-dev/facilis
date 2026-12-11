// Shared PGlite fixture for the persistent job-store suites (db-store.test.ts and
// db-store-recovery.test.ts). The suites are split to stay under the 300-line limit; each
// gets its own in-memory cluster, created from the real drizzle table definition so the
// store is exercised through the real policies and tenant-column default.
import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { getTableConfig, PgDialect } from "drizzle-orm/pg-core";

import type { FacilisDb } from "@facilis.dev/db";
import {
  createDb,
  ensureAppRole,
  facilisJobs,
  facilisTasks,
  facilisWorkflows,
  policyCreateSql,
  runWithPolicyScope,
  tenantDefaultSql,
} from "@facilis.dev/db";

import type { NewStoredJob, StoredJob } from "./contracts.ts";
import { createDbJobStore } from "./db-store.ts";

/** Deployment tenant; a second tenant proves the RLS boundary cannot be crossed. */
export const TENANT_ID = "cccccccc-cccc-cccc-cccc-cccccccccccc";
export const OTHER_TENANT = "dddddddd-dddd-dddd-dddd-dddddddddddd";
export const BASE = new Date("2026-11-07T12:00:00.000Z");
export const FINISHED = new Date("2026-11-07T12:30:00.000Z");

export type JobsTestStore = ReturnType<typeof createDbJobStore>;

export interface JobsTestContext {
  readonly db: FacilisDb;
  readonly store: JobsTestStore;
}

export async function createJobsTestContext(): Promise<JobsTestContext> {
  const db = await createDb();
  const tenantDefault = new PgDialect().sqlToQuery(tenantDefaultSql()).sql;
  const statements = [
    `CREATE TABLE facilis_jobs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      status text NOT NULL,
      input jsonb NOT NULL,
      output jsonb,
      error text,
      attempts integer NOT NULL DEFAULT 0,
      max_attempts integer NOT NULL,
      timeout_ms integer NOT NULL,
      run_at timestamptz NOT NULL DEFAULT now(),
      started_at timestamptz,
      finished_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      tenant_id uuid NOT NULL DEFAULT ${tenantDefault}
    )`,
    // The workflow and task tables are part of the same retention sweep (docs/JOBS.md §10),
    // so the fixture creates them from their real definitions too.
    `CREATE TABLE facilis_workflows (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      status text NOT NULL,
      input jsonb NOT NULL,
      progress jsonb NOT NULL DEFAULT '[]'::jsonb,
      plan jsonb NOT NULL DEFAULT '[]'::jsonb,
      current_step integer NOT NULL DEFAULT 0,
      current_job_id uuid,
      waiting_task_id uuid,
      attempts integer NOT NULL DEFAULT 0,
      output jsonb,
      error text,
      started_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      tenant_id uuid NOT NULL DEFAULT ${tenantDefault}
    )`,
    `CREATE TABLE facilis_tasks (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      workflow_id uuid,
      step_index integer,
      kind text NOT NULL,
      status text NOT NULL,
      decision text,
      title_key text NOT NULL,
      title_params jsonb NOT NULL DEFAULT '{}'::jsonb,
      payload jsonb,
      requested_by text,
      assigned_permission text,
      expires_at timestamptz,
      decided_by text,
      decided_at timestamptz,
      comment text,
      created_at timestamptz NOT NULL DEFAULT now(),
      tenant_id uuid NOT NULL DEFAULT ${tenantDefault}
    )`,
    "ALTER TABLE facilis_jobs ENABLE ROW LEVEL SECURITY",
    "ALTER TABLE facilis_workflows ENABLE ROW LEVEL SECURITY",
    "ALTER TABLE facilis_tasks ENABLE ROW LEVEL SECURITY",
    ...getTableConfig(facilisJobs).policies.map((policy) =>
      policyCreateSql("facilis_jobs", policy),
    ),
    ...getTableConfig(facilisWorkflows).policies.map((policy) =>
      policyCreateSql("facilis_workflows", policy),
    ),
    ...getTableConfig(facilisTasks).policies.map((policy) =>
      policyCreateSql("facilis_tasks", policy),
    ),
  ];
  await db.db.transaction(async (tx) => {
    // eslint-disable-next-line no-await-in-loop -- DDL must run in order on one connection.
    for (const statement of statements) await tx.execute(sql.raw(statement));
  });
  await ensureAppRole(db);
  return { db, store: createDbJobStore({ db, tenantId: TENANT_ID }) };
}

/** Empties the queue and the two retention neighbours so each test starts from a clean slate. */
export async function clearJobs(db: FacilisDb): Promise<void> {
  await db.db.execute(sql.raw("delete from facilis_jobs"));
  await db.db.execute(sql.raw("delete from facilis_workflows"));
  await db.db.execute(sql.raw("delete from facilis_tasks"));
}

let sequence = 0;

export function newJob(overrides: Partial<NewStoredJob> = {}): NewStoredJob {
  sequence += 1;
  return {
    id: randomUUID(),
    name: "purge",
    input: { olderThanDays: 7 },
    maxAttempts: 3,
    timeoutMs: 10_000,
    runAt: BASE,
    createdAt: new Date(BASE.getTime() + sequence),
    ...overrides,
  };
}

export async function insertAndClaim(
  store: JobsTestStore,
  job: NewStoredJob,
  now = BASE,
): Promise<StoredJob> {
  await store.insert(job);
  const [claimed] = await store.claim(now, 1);
  if (claimed === undefined) throw new Error("the job was not claimable");
  return claimed;
}

/** Seeds a workflow row; the workflow policies only read the tenant GUC the scope sets. */
export async function seedWorkflow(
  db: FacilisDb,
  seed: { readonly status: string; readonly finishedAt: Date | null; readonly createdAt: Date },
): Promise<string> {
  const rows = await runWithPolicyScope(db, { tenantId: TENANT_ID }, (tx) =>
    tx
      .insert(facilisWorkflows)
      .values({
        name: "chain",
        status: seed.status,
        input: {},
        startedAt: seed.createdAt,
        createdAt: seed.createdAt,
        finishedAt: seed.finishedAt,
      })
      .returning({ id: facilisWorkflows.id }),
  );
  const [row] = rows;
  if (row === undefined) throw new Error("the workflow row was not inserted");
  return row.id;
}

/** Seeds a task row (`createdAt` is its retention age column, docs/JOBS.md §10). */
export async function seedTask(
  db: FacilisDb,
  seed: { readonly status: string; readonly createdAt: Date },
): Promise<string> {
  const rows = await runWithPolicyScope(db, { tenantId: TENANT_ID }, (tx) =>
    tx
      .insert(facilisTasks)
      .values({
        kind: "approval",
        status: seed.status,
        titleKey: "task.title",
        createdAt: seed.createdAt,
      })
      .returning({ id: facilisTasks.id }),
  );
  const [row] = rows;
  if (row === undefined) throw new Error("the task row was not inserted");
  return row.id;
}

/** Every surviving workflow id, read through the same policy scope the store uses. */
export async function workflowIds(db: FacilisDb): Promise<string[]> {
  return runWithPolicyScope(db, { tenantId: TENANT_ID }, async (tx) =>
    (await tx.select({ id: facilisWorkflows.id }).from(facilisWorkflows)).map(
      (row) => row.id as string,
    ),
  );
}

/** Every surviving task id, read through the same policy scope the store uses. */
export async function taskIds(db: FacilisDb): Promise<string[]> {
  return runWithPolicyScope(db, { tenantId: TENANT_ID }, async (tx) =>
    (await tx.select({ id: facilisTasks.id }).from(facilisTasks)).map((row) => row.id as string),
  );
}
