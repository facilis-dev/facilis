// Retention queries over the three framework tables (D-20261211, docs/JOBS.md §10).
//
// Split out of db-store.ts to keep both modules under the 300-line gate: the store owns the
// transaction policy, this module owns the shape of the deletes. Terminal rows are history for
// both the engine and the workflow runner, so deleting them cannot change a live state machine;
// a queued/running/waiting/pending row is never in a terminal status and is never touched.
import { and, desc, inArray, lt } from "drizzle-orm";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";

import { facilisJobs, facilisTasks, facilisWorkflows } from "@facilis.dev/db";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import type { PruneOptions } from "./contracts.ts";

/** The terminal states of each table: the only rows retention may delete. */
const FINISHED_JOB_STATUSES = ["succeeded", "failed", "cancelled"] as const;
const FINISHED_WORKFLOW_STATUSES = ["succeeded", "failed", "cancelled"] as const;
const FINISHED_TASK_STATUSES = ["decided", "expired", "cancelled"] as const;

interface TableColumns {
  readonly table: AnyPgTable;
  readonly status: AnyPgColumn;
  /** Age column: finishedAt, except tasks, which record it on createdAt. */
  readonly age: AnyPgColumn;
  readonly id: AnyPgColumn;
  readonly finished: readonly string[];
}

async function pruneTable(
  tx: PolicyScopedDatabase,
  columns: TableColumns,
  options: PruneOptions,
): Promise<number> {
  const terminal = inArray(columns.status, [...columns.finished]);
  let removed = 0;
  if (options.finishedBefore !== undefined) {
    const aged = await tx
      .delete(columns.table)
      .where(and(terminal, lt(columns.age, options.finishedBefore)))
      .returning({ id: columns.id });
    removed += aged.length;
  }
  if (options.keepRows !== undefined && options.keepRows > 0) {
    // Postgres has no DELETE ... ORDER BY ... LIMIT, so the surplus ids are selected
    // newest-first and then deleted by id. Offset rather than slice: the row count is the
    // query's, not the process's.
    const surplus = await tx
      .select({ id: columns.id })
      .from(columns.table)
      .where(terminal)
      .orderBy(desc(columns.age))
      .offset(options.keepRows);
    const ids = surplus.map((row) => row.id);
    if (ids.length > 0) {
      const trimmed = await tx
        .delete(columns.table)
        .where(inArray(columns.id, ids))
        .returning({ id: columns.id });
      removed += trimmed.length;
    }
  }
  return removed;
}

/**
 * Deletes finished jobs, workflows and tasks. Returns the number of rows removed.
 *
 * Runs in the store's own policy scope (`jobs:read`/`jobs:exec` plus the tenant GUC), which
 * is also what the workflow and task policies require, so retention is ordinary app-role work
 * rather than a second escalation path. The age dimension runs first and the count one second,
 * so "keep the newest N" is applied to what survived the window.
 */
export async function pruneFinishedRows(
  tx: PolicyScopedDatabase,
  options: PruneOptions,
): Promise<number> {
  let removed = 0;
  removed += await pruneTable(
    tx,
    {
      table: facilisJobs,
      status: facilisJobs.status,
      age: facilisJobs.finishedAt,
      id: facilisJobs.id,
      finished: FINISHED_JOB_STATUSES,
    },
    options,
  );
  removed += await pruneTable(
    tx,
    {
      table: facilisWorkflows,
      status: facilisWorkflows.status,
      age: facilisWorkflows.finishedAt,
      id: facilisWorkflows.id,
      finished: FINISHED_WORKFLOW_STATUSES,
    },
    options,
  );
  removed += await pruneTable(
    tx,
    {
      table: facilisTasks,
      status: facilisTasks.status,
      age: facilisTasks.createdAt,
      id: facilisTasks.id,
      finished: FINISHED_TASK_STATUSES,
    },
    options,
  );
  return removed;
}
