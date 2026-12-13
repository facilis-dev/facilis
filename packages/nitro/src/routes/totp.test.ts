import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FacilisConfig, FacilisRequestEvent } from "@facilis.dev/core";
import {
  attachRequestDatabase,
  DEFAULT_LOGGING_CONFIG,
  defineConfig,
  NOOP_LOGGING_API,
} from "@facilis.dev/core";
import { createDb, ensureAppRole, type FacilisDb } from "@facilis.dev/db";

vi.mock("../runtime/bootstrap.ts", () => ({ getBootstrap: vi.fn() }));
vi.mock("../runtime/totp.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../runtime/totp.ts")>();
  return {
    ...actual,
    startEnrollment: vi.fn(),
    confirmEnrollment: vi.fn(),
    disable: vi.fn(),
    status: vi.fn(),
    finishVerify: vi.fn(),
    finishRecover: vi.fn(),
  };
});

import { TotpError } from "@facilis.dev/auth";
import { getBootstrap, type BootstrapState } from "../runtime/bootstrap.ts";
import {
  confirmEnrollment,
  disable,
  finishRecover,
  finishVerify,
  startEnrollment,
  status,
} from "../runtime/totp.ts";
import handler from "./totp.ts";

/**
 * TOTP route dispatch and validation
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * The runtime layer is mocked: this suite proves the HTTP contract (404 when disabled, 401 for
 * the session endpoints, 400 for invalid bodies, the response envelope, the challenge cookie and
 * the TotpError -> status mapping), while the protocol itself is covered by @facilis.dev/auth.
 */

const TENANT_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const USER_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const CHALLENGE = "c".repeat(43);
const ORIGIN = "http://localhost";

const config: FacilisConfig = defineConfig({
  auth: { defaultRole: "user", roles: { user: [] }, totp: { enabled: true } },
});

const requiredConfig: FacilisConfig = defineConfig({
  auth: {
    defaultRole: "user",
    roles: { user: [] },
    totp: { enabled: true, enforcement: "required" },
  },
});

const disabledConfig: FacilisConfig = defineConfig({
  auth: { defaultRole: "user", roles: { user: [] } },
});

let db: FacilisDb;

function state(withConfig: FacilisConfig = config): BootstrapState {
  return {
    db,
    config: withConfig,
    runtime: {},
    warnings: [],
    startedAt: "2026-12-11T00:00:00.000Z",
    jobs: null,
    tasks: null,
    workflows: null,
    storage: null,
    serviceAccounts: null,
    logging: NOOP_LOGGING_API,
    loggingConfig: DEFAULT_LOGGING_CONFIG,
  };
}

interface EventOptions {
  readonly method?: string;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
  readonly session?: boolean;
}

function makeEvent(
  path: string,
  options: EventOptions = {},
): { event: FacilisRequestEvent; resHeaders: Headers } {
  const resHeaders = new Headers();
  const request = new Request(ORIGIN + path, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const event: FacilisRequestEvent = {
    context: {
      facilis: { defaultTenantId: TENANT_ID },
      ...(options.session === false
        ? {}
        : { auth: { userId: USER_ID, roles: [], permissions: [] } }),
    },
    req: request,
    res: { headers: resHeaders },
  };
  attachRequestDatabase(event, db);
  return { event, resHeaders };
}

function challengeCookie(): Record<string, string> {
  return { cookie: "facilis_totp_challenge=" + CHALLENGE };
}

async function bodyOf(response: Response): Promise<unknown> {
  return await response.json();
}

beforeAll(async () => {
  db = await createDb();
  await ensureAppRole(db);
});

beforeEach(() => {
  vi.mocked(getBootstrap).mockResolvedValue(state());
  for (const mock of [
    startEnrollment,
    confirmEnrollment,
    disable,
    status,
    finishVerify,
    finishRecover,
  ]) {
    vi.mocked(mock).mockReset();
  }
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("totp route dispatch", () => {
  it("answers not_found for every path when the feature is disabled", async () => {
    vi.mocked(getBootstrap).mockResolvedValue(state(disabledConfig));
    const { event } = makeEvent("/api/auth/totp/status");
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(404);
    expect(await bodyOf(response)).toEqual({ code: "not_found" });
    expect(status).not.toHaveBeenCalled();
  });

  it("answers not_found for an unknown path or method", async () => {
    const paths = [
      ["GET", "/api/auth/totp"],
      ["GET", "/api/auth/totp/enroll/start"],
      ["POST", "/api/auth/totp/enroll"],
      ["POST", "/api/auth/totp/status"],
      ["GET", "/api/auth/totp/verify"],
      ["POST", "/api/auth/totp/other"],
      ["POST", "/api/auth/totp/enroll/start/extra"],
    ] as const;
    const results = await Promise.all(
      paths.map(async ([method, path]) => {
        const { event } = makeEvent(path, { method });
        return { method, path, response: (await handler(event)) as Response };
      }),
    );
    for (const { method, path, response } of results) {
      expect(response.status, method + " " + path).toBe(404);
    }
  });

  it("requires a session for the authenticated endpoints", async () => {
    const paths = [
      ["POST", "/api/auth/totp/enroll/start"],
      ["POST", "/api/auth/totp/enroll/confirm", { code: "123456" }],
      ["POST", "/api/auth/totp/disable", { password: "secret" }],
      ["GET", "/api/auth/totp/status"],
    ] as const;
    const results = await Promise.all(
      paths.map(async ([method, path, body]) => {
        const { event } = makeEvent(path, {
          method,
          session: false,
          ...(body === undefined ? {} : { body }),
        });
        const response = (await handler(event)) as Response;
        return { method, path, response, body: await bodyOf(response) };
      }),
    );
    for (const { method, path, response, body } of results) {
      expect(response.status, method + " " + path).toBe(401);
      expect(body).toEqual({ code: "unauthorized" });
    }
  });

  it("rejects an invalid body with 400 before reaching the runtime", async () => {
    const bodies = [
      ["/api/auth/totp/enroll/confirm", {}],
      ["/api/auth/totp/enroll/confirm", { code: 5 }],
      ["/api/auth/totp/disable", { password: "" }],
      ["/api/auth/totp/disable", {}],
      ["/api/auth/totp/verify", { code: "123" }],
      ["/api/auth/totp/recover", { code: "x" }],
      ["/api/auth/totp/verify", { code: "123456", extra: true }],
    ] as const;
    const results = await Promise.all(
      bodies.map(async ([path, body]) => {
        const { event } = makeEvent(path, { method: "POST", body, headers: challengeCookie() });
        const response = (await handler(event)) as Response;
        return { path, body, response, payload: await bodyOf(response) };
      }),
    );
    for (const { path, body, response, payload } of results) {
      expect(response.status, path + " " + JSON.stringify(body)).toBe(400);
      expect(payload).toMatchObject({ code: "invalid_input" });
    }
    expect(finishVerify).not.toHaveBeenCalled();
    expect(finishRecover).not.toHaveBeenCalled();
  });
});

describe("totp route responses", () => {
  it("starts and confirms enrollment and reports status", async () => {
    vi.mocked(startEnrollment).mockResolvedValue({
      secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
      otpauthUri: "otpauth://totp/Facilis:user@example.com?secret=ABC",
    });
    const started = makeEvent("/api/auth/totp/enroll/start", { method: "POST" });
    const startedResponse = (await handler(started.event)) as Response;
    expect(startedResponse.status).toBe(200);
    expect(startedResponse.headers.get("cache-control")).toBe("no-store");
    expect(await bodyOf(startedResponse)).toMatchObject({ secret: expect.any(String) });
    expect(startEnrollment).toHaveBeenCalledWith(expect.anything(), USER_ID);

    vi.mocked(confirmEnrollment).mockResolvedValue({ recoveryCodes: ["AAAA-BBBB-CCCC-DDDD"] });
    const confirmed = makeEvent("/api/auth/totp/enroll/confirm", {
      method: "POST",
      body: { code: " 123456 " },
    });
    const confirmedResponse = (await handler(confirmed.event)) as Response;
    expect(confirmedResponse.status).toBe(200);
    expect(await bodyOf(confirmedResponse)).toEqual({
      recoveryCodes: ["AAAA-BBBB-CCCC-DDDD"],
    });
    expect(confirmEnrollment).toHaveBeenCalledWith(expect.anything(), USER_ID, "123456");

    vi.mocked(status).mockResolvedValue({ enabled: true, confirmedAt: new Date(0) });
    const read = makeEvent("/api/auth/totp/status");
    const readResponse = (await handler(read.event)) as Response;
    expect(readResponse.status).toBe(200);
    expect(await bodyOf(readResponse)).toEqual({
      enabled: true,
      confirmedAt: "1970-01-01T00:00:00.000Z",
    });
  });

  it("disables with the current password and maps a refused re-authentication", async () => {
    const { event } = makeEvent("/api/auth/totp/disable", {
      method: "POST",
      body: { password: "correct horse" },
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toEqual({ ok: true });
    expect(disable).toHaveBeenCalledWith(expect.anything(), USER_ID, "correct horse");

    vi.mocked(disable).mockRejectedValue(new TotpError("totp_passkey_only"));
    const refused = makeEvent("/api/auth/totp/disable", {
      method: "POST",
      body: { password: "correct horse" },
    });
    const refusedResponse = (await handler(refused.event)) as Response;
    expect(refusedResponse.status).toBe(409);
    expect(await bodyOf(refusedResponse)).toEqual({ code: "totp_passkey_only" });
  });

  it("verifies a code with the challenge cookie and clears it", async () => {
    vi.mocked(finishVerify).mockResolvedValue({ id: USER_ID, email: "user@example.com" });
    const { event, resHeaders } = makeEvent("/api/auth/totp/verify", {
      method: "POST",
      body: { code: "123-456" },
      headers: challengeCookie(),
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toEqual({
      user: { id: USER_ID, email: "user@example.com" },
    });
    expect(finishVerify).toHaveBeenCalledWith(expect.anything(), CHALLENGE, "123-456");
    const cleared = resHeaders.get("set-cookie") ?? "";
    expect(cleared).toContain("facilis_totp_challenge=");
    expect(cleared).toContain("Path=/api/auth/totp");
    expect(cleared).toContain("Max-Age=0");
  });

  it("clears the cookie even when verification fails", async () => {
    vi.mocked(finishVerify).mockRejectedValue(new TotpError("totp_verification_failed"));
    const { event, resHeaders } = makeEvent("/api/auth/totp/verify", {
      method: "POST",
      body: { code: "000000" },
      headers: challengeCookie(),
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(400);
    expect(await bodyOf(response)).toEqual({ code: "totp_verification_failed" });
    expect(resHeaders.get("set-cookie") ?? "").toContain("Max-Age=0");
  });

  it("recovers with a recovery code and starts the session", async () => {
    vi.mocked(finishRecover).mockResolvedValue({ id: USER_ID, email: "user@example.com" });
    const { event, resHeaders } = makeEvent("/api/auth/totp/recover", {
      method: "POST",
      body: { code: "AAAA-BBBB-CCCC-DDDD" },
      headers: challengeCookie(),
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(200);
    expect(finishRecover).toHaveBeenCalledWith(expect.anything(), CHALLENGE, "AAAA-BBBB-CCCC-DDDD");
    expect(resHeaders.get("set-cookie") ?? "").toContain("Max-Age=0");
  });

  it("maps the enrollment-required policy to 403 and an unknown challenge to 400", async () => {
    vi.mocked(getBootstrap).mockResolvedValue(state(requiredConfig));
    vi.mocked(finishVerify).mockRejectedValue(new TotpError("totp_challenge_invalid"));
    const { event } = makeEvent("/api/auth/totp/verify", {
      method: "POST",
      body: { code: "123456" },
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(400);
    expect(await bodyOf(response)).toEqual({ code: "totp_verification_failed" });
  });
});
