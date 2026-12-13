import type { FacilisDb, ServiceAccount } from "@facilis.dev/db";
import { runAsServiceAccount } from "@facilis.dev/db";

import { withJobSpan } from "../telemetry/custom-spans.ts";
import type { JobExecutor } from "./contracts.ts";

/**
 * Runs every job attempt as the deployment's `jobs` service account (D-107, docs/JOBS.md §5/§7).
 *
 * The engine owns scheduling and input/output validation; this adapter owns the security
 * boundary: each attempt is its own transaction impersonating the service account, audited
 * like a route's sudo and guarded by the job's `dbTables` declaration (D-157), so a job body
 * never sees a policy-free client, the declaration is enforced and the trail names the job.
 *
 * A deployment without a resolved jobs account fails every attempt with the canonical
 * `service_account_unavailable` code instead of running unscoped or crashing the queue.
 */
export function createServiceAccountJobExecutor(
  db: FacilisDb,
  account: ServiceAccount | null,
): JobExecutor {
  // D-203: one custom span per attempt, around the whole elevation, so the job's DB spans
  // continue it.
  return async ({ definition, data, job, signal }) => {
    if (account === null) throw new Error("service_account_unavailable");
    return withJobSpan(definition.name, job.attempts, () =>
      runAsServiceAccount(
        db,
        {
          account,
          actor: `system:job:${definition.name}`,
          operation: `jobs:${definition.name}`,
          reason: `Background job "${definition.name}" (attempt ${job.attempts})`,
          // The declaration is required (possibly empty) and enforced inside the elevation: an
          // undeclared relation fails closed instead of being audited after the fact (D-157).
          dbTables: definition.dbTables,
          rawSql: definition.rawSql === true,
        },
        async (serviceDb) =>
          definition.run({
            jobId: job.id,
            name: definition.name,
            attempt: job.attempts,
            data,
            signal,
            db: serviceDb,
          }),
      ),
    );
  };
}
