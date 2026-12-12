import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { AuthContext } from "@facilis.dev/auth";
import type { FacilisDb } from "@facilis.dev/db";

import type { ServiceAccount } from "@facilis.dev/db";

import type { FacilisHandlerEvent, FacilisRequestEvent } from "./event.ts";
import type { JobsApi } from "./jobs.ts";
import { attachRequestDatabase } from "./request-database.ts";
import { defineAuthorizedHandler } from "./route.ts";
import type { SudoHandler } from "./sudo.ts";

const dbMock = vi.hoisted(() => {
  const calls: { db: unknown; scope: unknown }[] = [];
  const runWithPolicyScope = vi.fn(
    async (db: unknown, scope: unknown, fn: (tx: unknown) => Promise<unknown>) => {
      calls.push({ db, scope });
      return fn({ scopedFor: scope });
    },
  );
  const runWithServiceAccount = vi.fn(
    async (
      _db: unknown,
      options: { sudoId: string; account: { userId: string } },
      fn: (tx: unknown) => Promise<unknown>,
    ) => fn({ elevatedFor: options.sudoId, account: options.account.userId }),
  );
  return { calls, runWithPolicyScope, runWithServiceAccount };
});

// Only the db transaction runners are mocked: the audit sink and its fail-closed behaviour
// are the real @facilis.dev/db implementations, so the tests observe the production trail.
vi.mock("@facilis.dev/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@facilis.dev/db")>();
  return {
    ...actual,
    runWithPolicyScope: dbMock.runWithPolicyScope,
    runWithServiceAccount: dbMock.runWithServiceAccount,
  };
});

import { resetSudoAuditSink, setSudoAuditSink, type SudoAuditEvent } from "@facilis.dev/db";

const SESSION_HASH = "a".repeat(64);

/** The deployment's elevation identity: a user row with roles, resolved at boot. */
const ACCOUNT: ServiceAccount = {
  userId: "00000000-0000-0000-0000-0000000000aa",
  email: "system@facilis.invalid",
  roles: ["admin"],
  permissions: ["orders:read", "orders:write"],
};

const AUTH: AuthContext = {
  userId: "00000000-0000-0000-0000-000000000001",
  roles: ["user"],
  permissions: ["orders:read"],
  sessionHash: SESSION_HASH,
};

const FAKE_DB = { driver: "pglite", close: async () => {} } as unknown as FacilisDb;
// The context middleware always attaches the queue; its identity is irrelevant to sudo tests.
const JOBS = { enqueue: vi.fn() } as unknown as JobsApi;

interface FakeEventOptions {
  auth?: AuthContext | null;
  /** `false` models a deployment whose service account did not resolve at boot. */
  accounts?: boolean;
  requestId?: string;
  url?: string;
  method?: string;
}

function makeEvent(options: FakeEventOptions = {}): FacilisRequestEvent {
  const headers = new Headers();
  if (options.requestId !== undefined) headers.set("x-request-id", options.requestId);
  const event: FacilisRequestEvent = {
    context: {
      auth: options.auth === undefined ? AUTH : options.auth,
      facilis: {
        defaultTenantId: "tenant-1",
        jobs: JOBS,
        ...(options.accounts === false
          ? {}
          : { serviceAccounts: { system: ACCOUNT, jobs: ACCOUNT } }),
      },
    },
    req: {
      headers,
      url: options.url ?? "http://localhost/api/order-requests",
      method: options.method ?? "POST",
    },
  };
  attachRequestDatabase(event, FAKE_DB);
  return event;
}

/** The wrapper answers `internal_error`; the canonical code lives on the logged error. */
function failureCode(spy: ReturnType<typeof vi.spyOn>): string | undefined {
  const failure = spy.mock.calls.at(-1)?.[1] as { code?: string } | undefined;
  return failure?.code;
}

async function readBody(response: Response): Promise<{ code?: string }> {
  return (await response.json()) as { code?: string };
}

let audit: SudoAuditEvent[];
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  dbMock.calls.length = 0;
  dbMock.runWithPolicyScope.mockClear();
  dbMock.runWithServiceAccount.mockClear();
  audit = [];
  setSudoAuditSink((event) => audit.push(event));
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  resetSudoAuditSink();
  consoleError.mockRestore();
});

describe("ctx.sudo", () => {
  it("runs the callback elevated and records started then succeeded", async () => {
    const route = defineAuthorizedHandler(
      { permission: "orders:read", dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          {
            operation: "order-request:create",
            reason: "users cannot write order_requests directly",
            tables: ["order_requests"],
          },
          async (systemDb) => ({ systemDb }),
        ),
    );

    const result = (await route(makeEvent({ requestId: "req-1" }))) as {
      systemDb: { elevatedFor: string; account: string };
    };

    expect(dbMock.runWithServiceAccount).toHaveBeenCalledTimes(1);
    expect(audit.map((entry) => entry.event)).toEqual(["started", "succeeded"]);
    const [started, succeeded] = audit;
    expect(started).toMatchObject({
      id: expect.any(String),
      at: expect.any(String),
      actor: `user:${AUTH.userId}`,
      actorUserId: AUTH.userId,
      sessionHash: SESSION_HASH,
      // The effective identity is the account; the caller is the actor.
      roles: ACCOUNT.roles,
      actorRoles: ["user"],
      serviceUserId: ACCOUNT.userId,
      tenantId: "tenant-1",
      route: "/api/order-requests",
      method: "POST",
      permission: "orders:read",
      requestId: "req-1",
      operation: "order-request:create",
      reason: "users cannot write order_requests directly",
      tables: ["order_requests"],
    });
    expect(started?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    // The callback gets a distinct elevated client carrying the audit id.
    expect(result.systemDb.elevatedFor).toBe(started?.id);
    expect(result.systemDb.account).toBe(ACCOUNT.userId);
    expect(succeeded).toMatchObject({
      id: started?.id,
      event: "succeeded",
      outcome: "succeeded",
      durationMs: expect.any(Number),
    });
    // The session permissions travel in the scope for permission views (D-098).
    expect(dbMock.calls[0]?.scope).toMatchObject({
      tenantId: "tenant-1",
      userId: AUTH.userId,
      permissions: AUTH.permissions,
    });
  });

  it("audits failed and rethrows when the elevated callback throws", async () => {
    const route = defineAuthorizedHandler(
      { permission: "orders:read", dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          { operation: "order-request:create", reason: "why", tables: ["order_requests"] },
          async () => {
            throw new Error("unique violation");
          },
        ),
    );

    const response = (await route(makeEvent())) as Response;

    expect(response.status).toBe(500);
    expect(await readBody(response)).toEqual({ code: "internal_error" });
    expect(audit.map((entry) => entry.event)).toEqual(["started", "failed"]);
    expect(audit[1]).toMatchObject({
      event: "failed",
      outcome: "failed",
      errorCode: "handler_failed",
      durationMs: expect.any(Number),
    });
    expect(JSON.stringify(audit)).not.toContain("unique violation");
    expect(consoleError).toHaveBeenCalledWith(
      "facilis: authorized handler failed",
      expect.any(Error),
    );
  });

  it("rejects tables outside the route's dbTables before auditing or escalating", async () => {
    const route = defineAuthorizedHandler(
      { permission: "orders:read", dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          { operation: "order-request:create", reason: "why", tables: ["users"] },
          async () => "never",
        ),
    );

    const response = (await route(makeEvent())) as Response;

    expect(response.status).toBe(500);
    expect(dbMock.runWithServiceAccount).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
  });

  it("rejects an empty operation or reason", async () => {
    const route = defineAuthorizedHandler(
      { permission: "orders:read", dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          { operation: " ", reason: "why", tables: ["order_requests"] },
          async () => "never",
        ),
    );

    expect(((await route(makeEvent())) as Response).status).toBe(500);
    expect(dbMock.runWithServiceAccount).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
  });

  it("refuses a nested sudo and audits the outer failure", async () => {
    const route = defineAuthorizedHandler(
      { permission: "orders:read", dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo({ operation: "outer", reason: "why", tables: ["order_requests"] }, async () =>
          ctx.sudo(
            { operation: "inner", reason: "why", tables: ["order_requests"] },
            async () => "never",
          ),
        ),
    );

    const response = (await route(makeEvent())) as Response;

    expect(response.status).toBe(500);
    expect(dbMock.runWithServiceAccount).toHaveBeenCalledTimes(1);
    expect(audit.map((entry) => entry.event)).toEqual(["started", "failed"]);
  });

  it("fails closed when the audit sink throws, before the role switch", async () => {
    setSudoAuditSink(() => {
      throw new Error("sink down");
    });
    const elevated = vi.fn();
    const route = defineAuthorizedHandler(
      { permission: "orders:read", dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          { operation: "order-request:create", reason: "why", tables: ["order_requests"] },
          async () => {
            elevated();
            return "never";
          },
        ),
    );

    const response = (await route(makeEvent())) as Response;

    expect(response.status).toBe(500);
    expect(dbMock.runWithServiceAccount).not.toHaveBeenCalled();
    expect(elevated).not.toHaveBeenCalled();
    expect(consoleError).toHaveBeenCalledWith(
      "facilis: authorized handler failed",
      expect.any(Error),
    );
  });

  it("refuses a session elevation that names an actor", async () => {
    const route = defineAuthorizedHandler(
      { permission: "orders:read", dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          {
            operation: "order-request:create",
            reason: "why",
            tables: ["order_requests"],
            actor: "system:auth",
          },
          async () => "never",
        ),
    );

    const response = (await route(makeEvent())) as Response;

    expect(response.status).toBe(500);
    expect(dbMock.runWithServiceAccount).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
    expect(readFailureCode()).toBe("sudo_actor_not_allowed");
  });

  it("refuses an anonymous elevation that does not name an actor, before auditing", async () => {
    const route = defineAuthorizedHandler(
      { permission: [], dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          {
            operation: "public:notify",
            reason: "a public route has no session to attribute",
            tables: ["order_requests"],
          },
          async () => "never",
        ),
    );

    const response = (await route(makeEvent({ auth: null }))) as Response;

    expect(response.status).toBe(500);
    expect(dbMock.runWithServiceAccount).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
    expect(readFailureCode()).toBe("sudo_requires_actor");
  });

  it("runs an anonymous elevation as the named actor", async () => {
    const route = defineAuthorizedHandler(
      { permission: [], dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          {
            actor: "system:auth",
            operation: "auth:register",
            reason: "the anonymous caller cannot write the user row",
            tables: ["order_requests"],
          },
          async (elevatedDb) => ({ elevatedDb }),
        ),
    );

    const result = (await route(makeEvent({ auth: null }))) as { elevatedDb: { account: string } };

    expect(result.elevatedDb.account).toBe(ACCOUNT.userId);
    expect(audit.map((entry) => entry.event)).toEqual(["started", "succeeded"]);
    expect(audit[0]).toMatchObject({
      actor: "system:auth",
      roles: ACCOUNT.roles,
      serviceUserId: ACCOUNT.userId,
    });
    expect(audit[0]?.actorUserId).toBeUndefined();
    expect(audit[0]?.sessionHash).toBeUndefined();
  });

  it("fails closed when the deployment has no resolved service account", async () => {
    const route = defineAuthorizedHandler(
      { permission: "orders:read", dbTables: ["order_requests"] },
      async (_event, ctx) =>
        ctx.sudo(
          { operation: "order-request:create", reason: "why", tables: ["order_requests"] },
          async () => "never",
        ),
    );

    const response = (await route(makeEvent({ accounts: false }))) as Response;

    expect(response.status).toBe(500);
    expect(dbMock.runWithServiceAccount).not.toHaveBeenCalled();
    expect(audit).toEqual([]);
    expect(readFailureCode()).toBe("sudo_account_unavailable");
  });

  /** The wrapper answers `internal_error`; the canonical code lives on the logged error. */
  function readFailureCode(): string | undefined {
    return failureCode(consoleError);
  }

  it("never exposes the raw root client on the handler event", async () => {
    const outer = makeEvent({ auth: null });
    const route = defineAuthorizedHandler({ permission: [], dbTables: [] }, async (event, ctx) => {
      expectTypeOf(event).toEqualTypeOf<FacilisHandlerEvent>();
      // The type has no db; this cast lets the test also prove it at runtime.
      const facilis = event.context.facilis as unknown as Record<string, unknown> | undefined;
      return {
        facilis: event.context.facilis,
        hasDb: facilis !== undefined && "db" in facilis,
        scoped: ctx.db,
        reqShared: event.req === outer.req,
      };
    });

    const result = (await route(outer)) as {
      facilis: unknown;
      hasDb: boolean;
      scoped: unknown;
      reqShared: boolean;
    };

    // The handler event carries the tenant only: never the database, never the accounts.
    expect(result.facilis).toEqual({ defaultTenantId: "tenant-1" });
    expect(result.hasDb).toBe(false);
    expect(result.scoped).toBeDefined();
    expect(result.reqShared).toBe(true);
  });

  it("types ctx.sudo as the elevation handler", () => {
    defineAuthorizedHandler({ permission: [], dbTables: [] }, (_event, ctx) => {
      expectTypeOf(ctx.sudo).toEqualTypeOf<SudoHandler>();
      return null;
    });
  });
});
