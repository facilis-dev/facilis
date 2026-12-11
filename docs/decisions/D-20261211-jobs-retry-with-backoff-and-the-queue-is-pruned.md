# D-20261211-jobs-retry-with-backoff-and-the-queue-is-pruned — Jobs retry with backoff and the queue is pruned
**Status:** accepted (2026-12-11)

**Context.** The durable queue retries a failed attempt after a fixed `retryDelayMs` (5 s by
default), and nothing ever deletes a finished job: `facilis_jobs`, `facilis_workflows` and
`facilis_tasks` only grow. O-017 also listed a dev-only inspection endpoint and multi-instance
workers. The workflow construct landed (D-135, W1–W3), SPEC §7.10 deliberately has no HTTP job
endpoint, and the queue is one process by design (`docs/JOBS.md` §10).

**Decision.** Two additions are approved and land next:

1. **Exponential backoff with jitter.** The delay before attempt *n* is derived from the attempt
   count and a cap instead of the fixed `retryDelayMs`; `maxAttempts` and `timeoutMs` keep their
   meaning, and the jitter keeps a burst of failures from retrying in lockstep.
2. **Retention/pruning.** A configurable window (age and/or count) deletes finished jobs,
   workflows and tasks on boot and on an interval; a running or leased row is never deleted.

Not approved: a dev HTTP inspection endpoint (SPEC §7.10's deliberate omission stands; the dev log
and the workflow graph already show what happened) and multi-instance workers (out of scope,
`docs/JOBS.md` §10).

**Rejected.** *An inspection endpoint now* — it needs a production-404 gate, an origin allowlist,
pagination and an IDE surface, for a queue whose failures are already in the dev log.
*Multi-instance workers* — durable claim counters are the seam (D-135), but nothing this project
runs needs a second worker.

**Consequences.** O-017 is rescoped: the queue becomes bounded and retries spread out; the item
closes when both land. Until then the tables keep growing and retries stay fixed.

**Verification.** Pending implementation (follow-up): engine tests for the backoff sequence and a
PGlite test proving a finished row is pruned while a leased one survives; `JOBS.md` and SPEC
§7.10 updated with the retention configuration.
