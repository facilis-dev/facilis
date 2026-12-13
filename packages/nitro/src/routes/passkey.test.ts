import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FacilisConfig, FacilisRequestEvent } from "@facilis.dev/core";
import {
  attachRequestDatabase,
  DEFAULT_LOGGING_CONFIG,
  defineConfig,
  NOOP_LOGGING_API,
} from "@facilis.dev/core";
import { createDb, ensureAppRole, type FacilisDb } from "@facilis.dev/db";

vi.mock("../runtime/bootstrap.ts", () => ({ getBootstrap: vi.fn() }));
vi.mock("../runtime/passkeys.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../runtime/passkeys.ts")>();
  return {
    ...actual,
    listCredentials: vi.fn(),
    renameCredential: vi.fn(),
    deleteCredential: vi.fn(),
    startRegistration: vi.fn(),
    finishRegistration: vi.fn(),
    startLogin: vi.fn(),
    finishLogin: vi.fn(),
    enableOnly: vi.fn(),
    disableOnly: vi.fn(),
    startRecovery: vi.fn(),
    finishRecovery: vi.fn(),
    requestRecoveryEmail: vi.fn(),
    startEmailRecovery: vi.fn(),
  };
});

import {
  PasskeyError,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@facilis.dev/auth";
import { getBootstrap, type BootstrapState } from "../runtime/bootstrap.ts";
import {
  deleteCredential,
  disableOnly,
  enableOnly,
  finishLogin,
  finishRecovery,
  finishRegistration,
  listCredentials,
  renameCredential,
  requestRecoveryEmail,
  startEmailRecovery,
  startLogin,
  startRecovery,
  startRegistration,
} from "../runtime/passkeys.ts";
import handler from "./passkey.ts";

const TENANT_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const USER_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const CHALLENGE_ID = "a".repeat(64);
const ORIGIN = "http://localhost";

// The route test asserts dispatch, not the WebAuthn payload the library builds: the ceremony
// options only need to round-trip through the response envelope unchanged.
const CREATION_OPTIONS = { challenge: "abc" } as unknown as PublicKeyCredentialCreationOptionsJSON;
const REQUEST_OPTIONS = { challenge: "l1" } as unknown as PublicKeyCredentialRequestOptionsJSON;

const config: FacilisConfig = defineConfig({
  auth: { defaultRole: "user", roles: { user: [] }, passkeys: { enabled: true } },
});

const disabledConfig: FacilisConfig = defineConfig({
  auth: { defaultRole: "user", roles: { user: [] } },
});

const emailConfig: FacilisConfig = defineConfig({
  auth: {
    defaultRole: "user",
    roles: { user: [] },
    passkeys: { enabled: true, enforcement: "all", emailRecovery: true },
  },
});

let db: FacilisDb;

function state(withConfig: FacilisConfig = config): BootstrapState {
  return {
    db,
    config: withConfig,
    runtime: {},
    warnings: [],
    startedAt: "2026-12-06T00:00:00.000Z",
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

function cookieValue(resHeaders: Headers): string {
  return resHeaders.get("set-cookie") ?? "";
}

async function bodyOf(response: Response): Promise<unknown> {
  return await response.json();
}

beforeAll(async () => {
  db = await createDb();
  await ensureAppRole(db);
});

afterAll(async () => {
  await db.close();
});

beforeEach(() => {
  vi.mocked(getBootstrap).mockResolvedValue(state());
  for (const mock of [
    listCredentials,
    renameCredential,
    deleteCredential,
    startRegistration,
    finishRegistration,
    startLogin,
    finishLogin,
    enableOnly,
    disableOnly,
    startRecovery,
    finishRecovery,
    requestRecoveryEmail,
    startEmailRecovery,
  ]) {
    vi.mocked(mock).mockReset();
  }
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("passkey route dispatch", () => {
  it("answers not_found for every path when the feature is disabled", async () => {
    vi.mocked(getBootstrap).mockResolvedValue(state(disabledConfig));
    const results = await Promise.all(
      (
        [
          ["GET", "/api/auth/passkey/credentials"],
          ["POST", "/api/auth/passkey/login/options"],
          ["POST", "/api/auth/passkey/recover/options"],
        ] as const
      ).map(async ([method, path]) => {
        const { event } = makeEvent(path, { method });
        const response = (await handler(event)) as Response;
        return { response, body: await bodyOf(response) };
      }),
    );
    for (const { response, body } of results) {
      expect(response.status).toBe(404);
      expect(body).toEqual({ code: "not_found" });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(startLogin).not.toHaveBeenCalled();
  });

  it("answers not_found for an unknown path or method", async () => {
    const results = await Promise.all(
      (
        [
          ["GET", "/api/auth/passkey"],
          ["GET", "/api/auth/passkey/login"],
          ["GET", "/api/auth/passkey/login/options"],
          ["POST", "/api/auth/passkey/credentials"],
          ["GET", "/api/auth/passkey/other/route"],
          ["PUT", "/api/auth/passkey/credentials/abc"],
        ] as const
      ).map(async ([method, path]) => {
        const { event } = makeEvent(path, { method });
        return { method, path, response: (await handler(event)) as Response };
      }),
    );
    for (const { method, path, response } of results) {
      expect(response.status, method + " " + path).toBe(404);
    }
  });

  it("lists credentials for the session user with no-store", async () => {
    vi.mocked(listCredentials).mockResolvedValue([
      { id: "c1", label: "Laptop", createdAt: new Date(), lastUsedAt: null, transports: null },
    ]);
    const { event } = makeEvent("/api/auth/passkey/credentials");
    const response = (await handler(event)) as Response;

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await bodyOf(response)).toEqual({
      credentials: [
        {
          id: "c1",
          label: "Laptop",
          createdAt: expect.any(String),
          lastUsedAt: null,
          transports: null,
        },
      ],
    });
    expect(listCredentials).toHaveBeenCalledWith(expect.anything(), USER_ID);
  });

  it("requires a session for the session endpoints", async () => {
    const results = await Promise.all(
      (
        [
          ["GET", "/api/auth/passkey/credentials"],
          ["POST", "/api/auth/passkey/register/options"],
          ["POST", "/api/auth/passkey/only"],
          ["POST", "/api/auth/passkey/only/disable"],
        ] as const
      ).map(async ([method, path]) => {
        const { event } = makeEvent(path, { method, session: false });
        const response = (await handler(event)) as Response;
        return { path, response, body: await bodyOf(response) };
      }),
    );
    for (const { path, response, body } of results) {
      expect(response.status, path).toBe(401);
      expect(body).toEqual({ code: "unauthorized" });
    }
  });

  it("renames and deletes credentials, mapping not-found and the last-credential guard", async () => {
    vi.mocked(renameCredential).mockResolvedValue({
      id: "c1",
      label: "Primary",
      createdAt: new Date(),
      lastUsedAt: null,
      transports: null,
    });
    const patched = makeEvent("/api/auth/passkey/credentials/c1", {
      method: "PATCH",
      body: { label: "  Primary  " },
    });
    const patchedResponse = (await handler(patched.event)) as Response;
    expect(patchedResponse.status).toBe(200);
    expect(renameCredential).toHaveBeenCalledWith(expect.anything(), USER_ID, "c1", "Primary");

    vi.mocked(renameCredential).mockResolvedValue(null);
    const missing = makeEvent("/api/auth/passkey/credentials/c1", {
      method: "PATCH",
      body: { label: "Primary" },
    });
    expect(((await handler(missing.event)) as Response).status).toBe(404);

    vi.mocked(deleteCredential).mockResolvedValue(true);
    const deleted = makeEvent("/api/auth/passkey/credentials/c1", { method: "DELETE" });
    const deletedResponse = (await handler(deleted.event)) as Response;
    expect(deletedResponse.status).toBe(200);
    expect(await bodyOf(deletedResponse)).toEqual({ ok: true });

    vi.mocked(deleteCredential).mockRejectedValue(new PasskeyError("passkey_last_credential"));
    const last = makeEvent("/api/auth/passkey/credentials/c1", { method: "DELETE" });
    const lastResponse = (await handler(last.event)) as Response;
    expect(lastResponse.status).toBe(409);
    expect(await bodyOf(lastResponse)).toEqual({ code: "passkey_last_credential" });
  });

  it("issues registration options and stores the challenge in a scoped cookie", async () => {
    vi.mocked(startRegistration).mockResolvedValue({
      options: CREATION_OPTIONS,
      challengeId: CHALLENGE_ID,
    });
    const { event, resHeaders } = makeEvent("/api/auth/passkey/register/options", {
      method: "POST",
    });
    const response = (await handler(event)) as Response;

    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toEqual({ options: CREATION_OPTIONS });
    expect(startRegistration).toHaveBeenCalledWith(expect.anything(), USER_ID);
    const cookie = cookieValue(resHeaders);
    expect(cookie).toContain("facilis_passkey_challenge=" + CHALLENGE_ID);
    expect(cookie).toContain("Path=/api/auth/passkey");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Max-Age=300");
  });

  it("registers a credential and clears the challenge cookie", async () => {
    vi.mocked(finishRegistration).mockResolvedValue({
      id: "c1",
      label: "Laptop",
      createdAt: new Date(),
      lastUsedAt: null,
      transports: null,
    });
    const { event, resHeaders } = makeEvent("/api/auth/passkey/register/verify", {
      method: "POST",
      body: {
        response: {
          id: "credential",
          rawId: "credential",
          type: "public-key",
          response: { clientDataJSON: "client", attestationObject: "attestation" },
        },
        label: "Laptop",
      },
      headers: { cookie: "facilis_passkey_challenge=" + CHALLENGE_ID },
    });
    const response = (await handler(event)) as Response;

    expect(response.status).toBe(200);
    expect(finishRegistration).toHaveBeenCalledWith(
      expect.anything(),
      USER_ID,
      CHALLENGE_ID,
      expect.objectContaining({ label: "Laptop" }),
    );
    expect(cookieValue(resHeaders)).toContain("facilis_passkey_challenge=");
    expect(cookieValue(resHeaders)).toContain("Max-Age=0");
  });

  it("creates a session on login and returns the safe user", async () => {
    vi.mocked(startLogin).mockResolvedValue({
      options: REQUEST_OPTIONS,
      challengeId: CHALLENGE_ID,
    });
    vi.mocked(finishLogin).mockResolvedValue({ id: USER_ID, email: "user@example.com" });

    const options = makeEvent("/api/auth/passkey/login/options", {
      method: "POST",
      session: false,
    });
    expect(((await handler(options.event)) as Response).status).toBe(200);

    const verify = makeEvent("/api/auth/passkey/login/verify", {
      method: "POST",
      session: false,
      body: {
        response: {
          id: "credential",
          rawId: "credential",
          type: "public-key",
          response: {
            clientDataJSON: "client",
            authenticatorData: "data",
            signature: "signature",
          },
        },
      },
      headers: { cookie: "facilis_passkey_challenge=" + CHALLENGE_ID },
    });
    const response = (await handler(verify.event)) as Response;
    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toEqual({ user: { id: USER_ID, email: "user@example.com" } });
    expect(finishLogin).toHaveBeenCalledWith(expect.anything(), CHALLENGE_ID, expect.anything());
  });

  it("maps a verification failure to 400 passkey_verification_failed", async () => {
    vi.mocked(finishLogin).mockRejectedValue(new PasskeyError("passkey_verification_failed"));
    const { event } = makeEvent("/api/auth/passkey/login/verify", {
      method: "POST",
      session: false,
      body: {
        response: {
          id: "credential",
          rawId: "credential",
          type: "public-key",
          response: {
            clientDataJSON: "client",
            authenticatorData: "data",
            signature: "signature",
          },
        },
      },
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(400);
    expect(await bodyOf(response)).toEqual({ code: "passkey_verification_failed" });
  });

  it("toggles passkey-only and returns the recovery codes once", async () => {
    vi.mocked(enableOnly).mockResolvedValue(["abcde-fghjk"]);
    vi.mocked(disableOnly).mockResolvedValue();
    const enabled = makeEvent("/api/auth/passkey/only", {
      method: "POST",
      body: { password: "secret-1" },
    });
    const enabledResponse = (await handler(enabled.event)) as Response;
    expect(enabledResponse.status).toBe(200);
    expect(await bodyOf(enabledResponse)).toEqual({ recoveryCodes: ["abcde-fghjk"] });
    expect(enableOnly).toHaveBeenCalledWith(expect.anything(), USER_ID, "secret-1");

    const disabled = makeEvent("/api/auth/passkey/only/disable", {
      method: "POST",
      body: { recoveryCode: "abcde-fghjk" },
    });
    const disabledResponse = (await handler(disabled.event)) as Response;
    expect(disabledResponse.status).toBe(200);
    expect(await bodyOf(disabledResponse)).toEqual({ ok: true });
    expect(disableOnly).toHaveBeenCalledWith(expect.anything(), USER_ID, {
      recoveryCode: "abcde-fghjk",
    });
  });

  it("runs the recovery ceremony and creates a session on verify", async () => {
    vi.mocked(startRecovery).mockResolvedValue({
      options: CREATION_OPTIONS,
      challengeId: CHALLENGE_ID,
    });
    vi.mocked(finishRecovery).mockResolvedValue({ id: USER_ID, email: "user@example.com" });

    const options = makeEvent("/api/auth/passkey/recover/options", {
      method: "POST",
      session: false,
      body: { email: "user@example.com", recoveryCode: "abcde-fghjk" },
    });
    const optionsResponse = (await handler(options.event)) as Response;
    expect(optionsResponse.status).toBe(200);
    expect(startRecovery).toHaveBeenCalledWith(expect.anything(), {
      email: "user@example.com",
      recoveryCode: "abcde-fghjk",
    });

    const verify = makeEvent("/api/auth/passkey/recover/verify", {
      method: "POST",
      session: false,
      body: {
        response: {
          id: "credential",
          rawId: "credential",
          type: "public-key",
          response: { clientDataJSON: "client", attestationObject: "attestation" },
        },
      },
    });
    const verifyResponse = (await handler(verify.event)) as Response;
    expect(verifyResponse.status).toBe(200);
    expect(await bodyOf(verifyResponse)).toEqual({
      user: { id: USER_ID, email: "user@example.com" },
    });
  });

  it("rejects a malformed body with invalid_input", async () => {
    const badCode = makeEvent("/api/auth/passkey/recover/options", {
      method: "POST",
      session: false,
      body: { email: "not-an-email", recoveryCode: "" },
    });
    const badCodeResponse = (await handler(badCode.event)) as Response;
    expect(badCodeResponse.status).toBe(400);
    expect(await bodyOf(badCodeResponse)).toMatchObject({ code: "invalid_input" });

    const badResponse = makeEvent("/api/auth/passkey/login/verify", {
      method: "POST",
      session: false,
      body: { response: { id: "x", type: "public-key" } },
    });
    const badResponseResult = (await handler(badResponse.event)) as Response;
    expect(badResponseResult.status).toBe(400);
    expect(await bodyOf(badResponseResult)).toMatchObject({ code: "invalid_input" });
  });

  it("enforces the origin gate on the ceremony POSTs", async () => {
    const { event } = makeEvent("/api/auth/passkey/login/options", {
      method: "POST",
      session: false,
      headers: { origin: "https://evil.example.com" },
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(403);
    expect(startLogin).not.toHaveBeenCalled();
  });
  it("publishes the public capability slice", async () => {
    vi.mocked(getBootstrap).mockResolvedValue(state(emailConfig));
    const { event } = makeEvent("/api/auth/passkey/config");
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toEqual({ enforcement: "all", emailRecovery: true });
  });

  it("answers not_found for email recovery when the channel is disabled", async () => {
    const { event } = makeEvent("/api/auth/passkey/recover/email", {
      method: "POST",
      session: false,
      body: { email: "user@example.com" },
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(404);
    expect(await bodyOf(response)).toEqual({ code: "not_found" });
    expect(requestRecoveryEmail).not.toHaveBeenCalled();
  });

  it("requests a recovery link with a generic 202", async () => {
    vi.mocked(getBootstrap).mockResolvedValue(state(emailConfig));
    vi.mocked(requestRecoveryEmail).mockResolvedValue({
      sent: true,
      devLink: "http://localhost/recover/email?token=x",
    });
    const { event } = makeEvent("/api/auth/passkey/recover/email", {
      method: "POST",
      session: false,
      body: { email: "User@Example.com" },
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(202);
    expect(await bodyOf(response)).toEqual({
      sent: true,
      devLink: "http://localhost/recover/email?token=x",
    });
    expect(requestRecoveryEmail).toHaveBeenCalledWith(expect.anything(), "user@example.com");
  });

  it("issues registration options from a recovery link and stages the challenge cookie", async () => {
    vi.mocked(getBootstrap).mockResolvedValue(state(emailConfig));
    vi.mocked(startEmailRecovery).mockResolvedValue({
      options: CREATION_OPTIONS,
      challengeId: CHALLENGE_ID,
    });
    const { event, resHeaders } = makeEvent("/api/auth/passkey/recover/email/options", {
      method: "POST",
      session: false,
      body: { token: "t".repeat(32) },
    });
    const response = (await handler(event)) as Response;
    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toEqual({ options: CREATION_OPTIONS });
    expect(startEmailRecovery).toHaveBeenCalledWith(expect.anything(), "t".repeat(32));
    expect(cookieValue(resHeaders)).toContain("facilis_passkey_challenge=");
  });
});
