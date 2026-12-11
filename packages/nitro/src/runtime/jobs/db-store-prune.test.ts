import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { FacilisDb } from "@facilis.dev/db";

import type { PruneOptions } from "./contracts.ts";
import {
  BASE,
  seedTask,
  seedWorkflow,
  taskIds,
  workflowIds,
  type JobsTestStore,
} from "./db-store-test-harness.ts";
import {
  clearJobs,
  createJobsTestContext,
  insertAndClaim,
  newJob,
} from "./db-store-test-harness.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Outside the default 30-day window. */
const OLD = new Date(BASE.getTime() - 40 * DAY_MS);
/** Inside it. */
const RECENT = new Date(BASE.getTime() - DAY_MS);
const WINDOW: PruneOptions = { finishedBefore: new Date(BASE.getTime() - 30 * DAY_MS) };

let db: FacilisDb;
let store: JobsTestStore;

beforeAll(async () => {
  ({ db, store } = await createJobsTestContext());
}, 30_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await clearJobs(db);
});

describe("createDbJobStore.prune", () => {
  it("deletes a finished job outside the window and keeps a recent one", async () => {
    const old = newJob();
    await insertAndClaim(store, old);
    await store.complete(old.id, { status: "succeeded", output: {}, finishedAt: OLD });
    const recent = newJob();
    await insertAndClaim(store, recent);
    await store.complete(recent.id, { status: "failed", error: "boom", finishedAt: RECENT });
    // A running row is claimed before the queued one is inserted, so the claim is unambiguous.
    const running = newJob({ createdAt: OLD, runAt: OLD });
    await insertAndClaim(store, running, OLD);
    // Not terminal: retention must never see these two, whatever their age.
    const queued = newJob({ createdAt: OLD, runAt: OLD });
    await store.insert(queued);

    await expect(store.prune(WINDOW)).resolves.toBe(1);
    await expect(store.get(old.id)).resolves.toBeNull();
    expect(await store.get(recent.id)).not.toBeNull();
    expect(await store.get(queued.id)).not.toBeNull();
    expect(await store.get(running.id)).not.toBeNull();
  }, 30_000);

  it("keeps exactly the newest N finished rows with keepRows", async () => {
    const ids: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      const job = newJob();
      // oxlint-disable-next-line no-await-in-loop -- one row per iteration keeps the order readable
      await insertAndClaim(store, job);
      // oxlint-disable-next-line no-await-in-loop -- claim then complete on the same row
      await store.complete(job.id, {
        status: "succeeded",
        output: {},
        finishedAt: new Date(BASE.getTime() - index * 1_000),
      });
      ids.push(job.id);
    }
    // A queued row is not a survivor: the cap is over terminal rows only.
    const queued = newJob();
    await store.insert(queued);

    await expect(store.prune({ keepRows: 2 })).resolves.toBe(2);
    // The first two ids carry the two newest finishedAt values.
    await expect(store.get(ids[0] ?? "")).resolves.not.toBeNull();
    await expect(store.get(ids[1] ?? "")).resolves.not.toBeNull();
    await expect(store.get(ids[2] ?? "")).resolves.toBeNull();
    await expect(store.get(ids[3] ?? "")).resolves.toBeNull();
    await expect(store.get(queued.id)).resolves.not.toBeNull();
  }, 30_000);

  it("prunes finished workflows on finishedAt and leaves waiting ones alone", async () => {
    const old = await seedWorkflow(db, { status: "succeeded", finishedAt: OLD, createdAt: OLD });
    const recent = await seedWorkflow(db, { status: "failed", finishedAt: RECENT, createdAt: OLD });
    const waiting = await seedWorkflow(db, { status: "waiting", finishedAt: null, createdAt: OLD });

    await expect(store.prune(WINDOW)).resolves.toBe(1);
    const surviving = await workflowIds(db);
    expect(surviving).not.toContain(old);
    expect(surviving).toContain(recent);
    expect(surviving).toContain(waiting);
  }, 30_000);

  it("prunes decided and expired tasks on createdAt and leaves pending ones alone", async () => {
    const decided = await seedTask(db, { status: "decided", createdAt: OLD });
    const expired = await seedTask(db, { status: "expired", createdAt: OLD });
    const recent = await seedTask(db, { status: "cancelled", createdAt: RECENT });
    const pending = await seedTask(db, { status: "pending", createdAt: OLD });

    await expect(store.prune(WINDOW)).resolves.toBe(2);
    const surviving = await taskIds(db);
    expect(surviving).not.toContain(decided);
    expect(surviving).not.toContain(expired);
    expect(surviving).toContain(recent);
    expect(surviving).toContain(pending);
  }, 30_000);

  it("applies keepRows per table, newest first, on workflows and tasks too", async () => {
    const moments = [0, 1, 2].map((index) => new Date(BASE.getTime() - index * 1_000));
    const workflows = await Promise.all(
      moments.map((at) => seedWorkflow(db, { status: "succeeded", finishedAt: at, createdAt: at })),
    );
    const tasks = await Promise.all(
      moments.map((at) => seedTask(db, { status: "decided", createdAt: at })),
    );

    // Two of three rows per table are surplus; the queue is empty here.
    await expect(store.prune({ keepRows: 1 })).resolves.toBe(4);
    expect(await workflowIds(db)).toEqual([workflows[0]]);
    expect(await taskIds(db)).toEqual([tasks[0]]);
  }, 30_000);

  it("deletes nothing when no dimension is configured", async () => {
    const job = newJob();
    await insertAndClaim(store, job);
    await store.complete(job.id, { status: "succeeded", output: {}, finishedAt: OLD });
    await seedWorkflow(db, { status: "succeeded", finishedAt: OLD, createdAt: OLD });

    // Both dimensions off is the config's "retention disabled" state; the store keeps it.
    await expect(store.prune({})).resolves.toBe(0);
    expect(await store.get(job.id)).not.toBeNull();
    expect(await workflowIds(db)).toHaveLength(1);
  }, 30_000);
});
