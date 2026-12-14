# Background jobs — design

**Status:** implemented (D-107); D-157's applied `dbTables` declaration extends to jobs (D-162).
This document is the design reference behind SPEC §5.6, §7.1 and §7.9: the contract, the
runtime semantics and the rejected alternatives, including the evaluation of Nitro's own task
system requested before the feature was accepted.

## 1. What the feature must do

From the request:

1. A config setting defines the maximum number of jobs in parallel, retries, and the rest.
2. Project code can start a job and/or schedule it at an instant in the future.
3. A job receives serialized input data, always runs in a **system context**, and returns
   serialized data.
4. Creating a job returns an **id** usable to check it or force it to stop.
5. Jobs are launched and managed **only in a system context**.
6. Functions exist to read the running jobs, the queue, and the rest of the state.
7. Jobs are independent: chaining lives in the workflow layer above the queue
   ([WORKFLOWS.md](./WORKFLOWS.md), D-135), never inside a job body.

## 2. Placement — no new package

The feature reuses the existing layer split instead of adding a `@facilis.dev/jobs` package
(the framework packages are published npm packages now, D-166, so the old "a new package would
change the vendored IDE template" reason is outdated; the decision stands on scope — the job
surface is small enough for the three existing layers):

| Layer | Owns |
|---|---|
| `@facilis.dev/core` | The public contract: `FacilisJobsConfig`, `defineJob`, `JobsApi`, `JobRecord`, `JobError`, serialization, route-context `ctx.jobs`. |
| `@facilis.dev/db` | The `facilis_jobs` table (schema + RLS), re-exported by the project's `db/schema.ts` so the declared schema owns it — the dev boot reconciles it (migrations are retired, D-158/D-201). |
| `@facilis.dev/nitro` | The runtime: `#facilis/jobs` virtual module, definition registry, scheduler engine, stores, boot wiring, `ctx.jobs` injection. |

## 3. Nitro's task system — evaluated, not adopted

Nitro v3 ships an experimental task system: `server/tasks/**` scanned when
`experimental.tasks` is on, `defineTask`/`runTask` from `nitro/task`, and
`scheduledTasks` cron strings in the Nitro config. It was evaluated against the
requirements above and rejected as the job runtime. Evidence is the pinned
`nitro@3.0.260903-beta` source under `packages/nitro/node_modules/nitro/dist`:

- **Deduplicated by task name.** `runTask` keeps one in-flight promise per name and returns
  it to every caller (`runtime/internal/task.mjs`: `if (__runningTasks__[name]) return
  __runningTasks__[name]`). Two independent instances of the same job with different
  payloads cannot run, with themselves or in parallel — requirement 7.
- **No queue, id, status, retry, timeout or cancellation.** `runTask` invokes the handler
  and returns its result: no record is created, so there is nothing to list, inspect or stop
  — requirements 2, 4, 6.
- **Scheduling is static cron, not "at instant X".** `scheduledTasks` is a Nitro config map
  (`cron expression -> task names`) started by `startScheduleRunner` with `croner`;
  project code cannot schedule a one-shot run at a chosen future instant — requirement 2.
- **No serialization/validation contract.** `payload` is `Record<string, unknown>` and the
  result is `{ result?: RT }` with no schema, no JSON round-trip and no typed contract —
  requirement 3.
- **No elevated context, no audit.** A task is an arbitrary function; there is no
  `runAsServiceAccount` wrapper, no service account and no sudo-audit entry, so a task that
  touches the DB runs as the connecting role — requirement 3/5.
- **A dev HTTP surface we must not expose.** The `nitro-dev` preset mounts
  `/_nitro/tasks/**` unconditionally (`_presets.mjs`; handler in
  `runtime/internal/routes/dev-tasks.mjs`): `GET/POST /_nitro/tasks/:name` executes a task
  with an arbitrary payload, unauthenticated, with no origin allowlist — against SPEC §8.5
  and invariant 6.
- **Experimental + process-local.** It is behind `experimental.tasks`, scans
  `server/tasks`, and `runTask` state is an in-process object; nothing persists or
  recovers across the Nitro worker reloads the IDE triggers on every project edit.

**Decision.** Do not enable `experimental.tasks` and do not import `nitro/task`. Keep the
one convention that fits this repo — **named, server-side definitions in a scanned folder, one
default export per file** — and implement the queue on framework primitives (Drizzle,
`runAsServiceAccount`, Zod, config), which the requirements need anyway.

## 4. Config

`facilis.config.ts` gains a `jobs` section (`FacilisJobsConfig`); every key has a default:

| Key | Default | Meaning |
|---|---|---|
| `maxConcurrent` | `2` | Attempts executing at the same time. |
| `maxAttempts` | `1` | Total attempts including the first; `1` = no retry. |
| `retryDelayMs` | `5000` | Base delay of the retry backoff; it doubles per attempt. |
| `retryMaxDelayMs` | `300000` | Ceiling the backoff stops doubling at. |
| `timeoutMs` | `30000` | Wall-clock bound of one attempt. |
| `pollIntervalMs` | `1000` | Scheduler tick (also bounded by "enqueue wakes the tick"). |
| `persist` | `true` | Keep queue state in `facilis_jobs`; `false` uses the in-memory store. |
| `retentionDays` | `30` | Delete finished rows older than this; `0` disables the age dimension. |
| `retentionMaxRows` | `1000` | Keep only the newest N finished rows per table; `0` disables the count dimension. |
| `retentionSweepMs` | `3600000` | Retention sweep interval, minimum `1000`; both dimensions at `0` disables the sweep. |

A definition may override `maxAttempts` and `timeoutMs`; otherwise the config applies.

## 5. Definition contract

```ts
// server/jobs/purge-completed-todos.ts — one default export per file.
import { z } from "@facilis.dev/core/zod";
import { defineJob } from "@facilis.dev/core";
import { todos } from "~/db/schema";

export default defineJob({
  name: "purge-completed-todos",
  input: z.object({ olderThanDays: z.number().int().positive().default(7) }),
  output: z.object({ deleted: z.number().int() }),
  dbTables: ["todos"],      // REQUIRED: tables/views the run body reaches; [] = none (D-162)
  rawSql: false,            // optional: allow db.execute; default false (D-162)
  maxAttempts: 3,           // optional override of jobs.maxAttempts
  timeoutMs: 10_000,        // optional override of jobs.timeoutMs
  async run({ data, db, signal, jobId, attempt }) {
    // db is the elevated transaction: it runs as the deployment's `jobs` service account.
    return { deleted: 0 };
  },
});
```

- `name` is the enqueue key, unique across the registry.
- `input`/`output` are Zod schemas; both sides are parsed and must survive a JSON
  round-trip (`JobJson`). Invalid input at enqueue is a `JobError` with code
  `job_invalid_input`; an invalid output fails the attempt (`job_invalid_output`).
- Definitions live in `server/jobs/**/*.ts` (nested directories allowed; `.test.ts`
  ignored) and are loaded through the `#facilis/jobs` virtual module. An invalid or
  duplicate definition becomes a `job_definition_invalid` manifest warning and is skipped;
  it never breaks boot.
- Every definition's required `dbTables` (tables and views; `[]` = no relation) is the
  declaration the runtime **enforces**: `runAsServiceAccount(db, { account: <jobs account>,
  actor: "system:job:<name>", operation: "jobs:<name>", reason, dbTables, rawSql }, fn)` opens
  the attempt's own transaction, impersonates that account and wraps the client in
  `guardDatabase`, so an undeclared relation fails closed with `table_not_declared` and
  `db.execute` without `rawSql: true` with `raw_sql_not_allowed` (D-157/D-162). Unlike a
  route's elevation, it accepts an empty declaration — a job may touch no relation — while
  `ctx.sudo` keeps requiring a non-empty subset of the route's `dbTables`.
- A declaration violation is **terminal**: the attempt fails with the stable code and is not
  retried, and the audit `failed` entry records the code, never the relation name. The
  started/succeeded/failed entries record the declared set; the `succeeded` one adds the
  relations actually observed (`observedTables`).
- **Static checks.** `@facilis.dev/analyze` reads every definition into `jobs`/`jobRelations` facts
  (following project-local helper calls; views count as relations; package calls stay opaque)
  and reports `job-definition`/`job-definition-static` (warnings), `job-table-undeclared`,
  `job-table-unresolved` and `job-raw-sql` (errors) and `job-table-unused` (warning); the
  `jobs-gate.test.ts` CI gate runs it over the shipped example (D-154 pattern) and AI
  validator rule 19 `job-table-declared` covers patches (SPEC §9.3). Jobs are not project-graph
  nodes yet.

## 6. Runtime API — server-only

`defineAuthorizedHandler` exposes `ctx.jobs` (`JobsApi`). There is **no HTTP endpoint**
to enqueue, list or cancel jobs: the API is reachable only from server code, which is what
"launched and managed in a system context" means at the boundary. A project that wants an
authenticated surface writes a normal `defineAuthorizedHandler` route with its own
permission + Zod body and calls `ctx.jobs` (the example app does exactly that).

```ts
interface JobsApi {
  enqueue(name: string, data: unknown, options?: { runAt?: string | Date; delayMs?: number }): Promise<{ id: string }>;
  get(id: string): Promise<JobRecord | null>;
  list(options?: { status?: JobStatus | JobStatus[]; name?: string; limit?: number }): Promise<JobRecord[]>;
  queue(): Promise<JobRecord[]>;     // status "queued", run_at ascending
  running(): Promise<JobRecord[]>;   // status "running"
  cancel(id: string): Promise<boolean>;
  stats(): Promise<JobQueueStats>;
  bindScope?(scope: PolicyScopedDatabase): JobsApi;   // framework plumbing, see §8
}
```

- A route always has `ctx.jobs`. If the runtime failed to boot (the `jobs_boot_failed` manifest
  warning), the context middleware omits `facilis.jobs` and `defineAuthorizedHandler` substitutes
  an unavailable API: every call rejects with `JobError` code `job_unavailable`. A route that
  does not touch jobs is unaffected by a broken queue; a route that calls `ctx.jobs` can catch
  the coded error and answer with its own failure code. The framework never turns a broken queue
  into a framework-wide 500. `unavailableJobs()` is internal — only the code is public through
  `JobError`.
- **Permissions (D-145).** The queue's RLS policies are permission-gated: `SELECT` needs
  `jobs:read`, `INSERT`/`UPDATE`/`DELETE` need `jobs:exec`. The route must therefore declare one of
  those permissions (`permission: ["jobs:read"]` / `["jobs:exec"]`) and the role must carry it;
  a handler that calls `ctx.jobs` without the permission is denied by the database, not just by
  the wrapper's own check. Both permissions are declared in `facilis.config.ts` like any other.
  There is no owner column: **which jobs a user sees is the endpoint's decision** (filter in the
  handler if the app needs per-user visibility). An anonymous route that must enqueue goes
  through `ctx.sudo` with `actor: "system:jobs"` and `tables: ["facilis_jobs"]` (audited).
- `ctx.jobs` is bound to the request's policy-scoped transaction (`bindScope`):
  queue calls join the transaction the handler already runs in, because PGlite has a single
  connection and a nested `BEGIN` would deadlock the request (see §8). This is framework
  plumbing, not an app-facing knob.
- `enqueue` returns `{ id }` immediately; `runAt` is an ISO instant or `Date`
  (`delayMs` is the relative form; the two are mutually exclusive).
- `cancel` removes a queued job (`cancelled`) or aborts a running one; the attempt's
  `AbortSignal` fires and the engine marks the job `cancelled` when it settles. Unknown or
  already-terminal ids return `false`.
- `JobRecord` carries the serialized input/output, attempts/maxAttempts, timeout, ISO
  timestamps, and the last error message (server-only). `list` defaults to 50 rows, max
  200.
- Statuses: `queued | running | succeeded | failed | cancelled`. Jobs are independent: the
  context of a job does not expose `jobs.enqueue`, so no chain is expressible (a workflow
  construct is O-017).

## 7. Execution semantics

- **Concurrency.** The engine starts at most `maxConcurrent` attempts; a slot frees when the
  attempt settles (success, failure, timeout, cancellation). Enqueue wakes the tick.
- **Retry.** A failed attempt with `attempts < maxAttempts` returns the job to `queued`
  with the last error retained and `runAt = now + delay`, where
  `ceiling = min(retryMaxDelayMs, retryDelayMs * 2 ** (attempts - 1))` and
  `delay = max(1, floor(ceiling / 2 + random() * ceiling / 2))` — equal jitter, half fixed and
  half drawn at random, so a burst of failures does not return to the queue in lockstep.
  `attempts` is the count `claim` already incremented, so the first retry waits half to all of
  `retryDelayMs`. Attempts are at-least-once: a job that crashes the worker may be re-run after
  recovery. A declaration violation is the exception: it is terminal, because the definition
  cannot change between attempts.
- **Timeout.** One attempt is bounded by `timeoutMs`; the engine aborts the signal and
  records a `timeout after <n>ms` failure. JavaScript cannot force-kill a running function,
  so a job that ignores the signal keeps running while the engine has already moved on — the
  signal is the contract, not a kill.
- **Elevated context.** The executor wraps the definition's `run` in `runAsServiceAccount`
  with the deployment's `jobs` account; the job body never sees a policy-free client, only the
  impersonated transaction, and that client is guarded by the definition's `dbTables` (D-162).
  A deployment whose `jobs` account did not resolve fails the attempt with a stable code.
- **Independence.** The engine has no dependency graph and no parent/child link.

## 8. Persistence and recovery

`facilis_jobs` (table in `@facilis.dev/db`, tenant-scoped with the restrictive
`tenantIsolationPolicy`, `enableRLS`, plus the per-command `jobs:read`/`jobs:exec` policies of
D-145) is re-exported by the project's `db/schema.ts` and therefore part of the declared schema
the dev boot reconciles, like the auth tables (migrations are retired, D-158/D-201). The engine's own reads/writes run as `facilis_app` under the
deployment tenant with the framework permissions in scope (`runWithPolicyScope`); a request
carries the session's permissions. RLS applies in both cases and the sudo audit stays for job
bodies only, where it records the declared `dbTables` and, on `succeeded`, the observed
relations (D-162).

The store is transaction-aware: `JobStore.scoped(requestTx)` returns a view whose operations
join that transaction. The route wrapper binds `ctx.jobs` to it through `JobsApi.bindScope`,
so enqueue/get/list/cancel issued from a handler are part of the request transaction instead of
a second `BEGIN` on the single PGlite connection (which deadlocks: the request waits for the
queue call, the queue call waits for the request transaction). Engine ticks, attempts and
recovery run outside any request and keep owning their transactions.

- With `persist: true` and an available table, queue state survives the dev-server worker
  reload / process restart (PGlite dev snapshot included).
- If the table is missing (project not migrated yet) the boot records a
  `jobs_table_missing` warning and degrades to the in-memory store: jobs still work, but a
  reload loses queued work. `persist: false` selects the memory store explicitly.
- Any other failure while building or starting the runtime is a `jobs_boot_failed` warning and
  `ctx.jobs` is absent; boot itself never fails because of jobs. A store/scheduler failure
  during a tick is reported once per context as a `jobs_runtime_error` warning.
- On boot, rows left `running` by a killed process are recovered: re-queued at `now` when
  `attempts < maxAttempts`, otherwise `failed` with an `interrupted` error. This is the
  at-least-once counterpart of a hard worker reload.
- Finished rows do not accumulate: a retention sweep prunes the queue, the workflows and the
  tasks on boot and on an interval (§10).

## 9. File layout

```
packages/core/src/jobs.ts           public types, defineJob, isJobDefinition, JobError, serializeJobData
packages/core/src/jobs-config.ts    FacilisJobsConfig schema + defaults
packages/db/src/jobs.ts             facilisJobs table (schema + RLS) + row types
packages/nitro/src/runtime/jobs/
  contracts.ts                      internal StoredJob/JobStore/JobExecutor/JobTimers
  engine.ts                         scheduler: concurrency, retry, timeout, cancel, stats
  engine-support.ts                 engine helpers/constants (split for the 300-line gate)
  retry-delay.ts                    pure backoff helper: equal jitter over the capped ceiling
  retention.ts                      retention sweep: once at start, then per retentionSweepMs
  memory-store.ts                   JobStore fallback
  definitions.ts                    registry from the virtual module (dedupe, warnings)
  db-store.ts                       Drizzle-backed JobStore over facilis_jobs
  db-store-prune.ts                 retention SQL over facilis_jobs/workflows/tasks
  row-mapping.ts                    facilis_jobs row <-> StoredJob mapping shared with db-store
  executor.ts                       runAsServiceAccount-backed JobExecutor
  boot.ts                           registry + store choice + engine start, manifest warnings
  runtime.ts                        JobsApi adapter: enqueue validation + StoredJob -> ISO record
packages/nitro/src/module.ts        registers #facilis/jobs (server/jobs/**/*.ts)
packages/nitro/src/runtime/bootstrap.ts  starts the runtime, carries it in BootstrapState
packages/nitro/src/middleware/context.ts exposes event.context.facilis.jobs
```

## 10. Retention, and what stays out of scope (O-017)

The queue is bounded (D-20261211-jobs-retry-with-backoff-and-the-queue-is-pruned). A retention
sweep deletes framework history on boot and on an interval; retries back off exponentially.

- **What is deleted.** Finished rows only: `facilis_jobs` and `facilis_workflows` in
  `succeeded`/`failed`/`cancelled` (age column `finishedAt`), and `facilis_tasks` in
  `decided`/`expired`/`cancelled` (age column `createdAt`, where a standalone task's age
  actually starts; the task row has no `finishedAt`). A `queued`, `running`, `waiting` or
  `pending` row is live state, not history, and is never deleted.
- **Two independent dimensions.** `retentionDays` deletes rows older than the window;
  `retentionMaxRows` keeps only the newest N terminal rows per table — the surplus ids are
  selected newest-first with an offset and then deleted, because Postgres has no
  `DELETE … ORDER BY … LIMIT`. The age delete runs first, so the cap applies to what the window
  kept. `0` disables one dimension; both `0` disables the sweep entirely.
- **Where it runs.** `createRetentionSweeper` (`retention.ts`) sweeps once at start and then
  once per `retentionSweepMs`, re-armed after each sweep so a slow prune cannot stack. It uses
  the store's own policy scope (the `jobs:read`/`jobs:exec` framework permissions and the
  tenant GUC the workflow/task policies also require), so retention has no escalation path of its
  own. A failing prune is reported once per context as a `jobs_runtime_error` warning and the
  sweep is re-armed; it never throws into boot and never stops the queue.
- **Still out of scope.** Multi-instance/distributed workers (the engine assumes one process per
  database), a dev-only HTTP inspection endpoint — SPEC §7.10 deliberately has none, since the
  dev log and the workflow graph already show what happened and `ctx.jobs`/`ctx.workflows` stay
  server-only — and serverless scheduling guarantees. Project-graph nodes/edges for jobs are
  deferred (D-162). The durable parts (a persisted queue, an explicit claim/attempt counter) are
  the seam the workflow construct reuses; a workflow is implemented above the queue in
  [WORKFLOWS.md](./WORKFLOWS.md) (D-135, W1–W3 landed; SPEC §7.10).
