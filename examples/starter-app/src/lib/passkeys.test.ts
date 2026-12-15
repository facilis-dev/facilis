import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@facilis.dev/auth/browser";
import en from "../../locales/en.json";

/**
 * The library is mocked, not the WebAuthn API: a fake navigator.credentials would be brittle and
 * tests nothing of our code, while the library boundary is exactly what the helper wraps.
 */
const webauthn = vi.hoisted(() => ({
  browserSupportsWebAuthn: vi.fn(),
  platformAuthenticatorIsAvailable: vi.fn(),
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
}));

vi.mock("@facilis.dev/auth/browser", () => webauthn);

import {
  deletePasskey,
  disablePasskeyOnly,
  enablePasskeyOnly,
  isPasskeyCancellation,
  isPasskeySupported,
  listPasskeys,
  loginWithPasskey,
  passkeyErrorMessageKey,
  recoverWithPasskey,
  registerPasskey,
  renamePasskey,
  verifyPasskeyRecovery,
} from "./passkeys.ts";
import {
  fetchPasskeyConfig,
  requestRecoveryEmail,
  startEmailRecovery,
} from "./passkeys-recovery.ts";

const CREATION_OPTIONS: PublicKeyCredentialCreationOptionsJSON = {
  rp: { id: "example.test", name: "Facilis" },
  user: { id: "dXNlcg", name: "user@example.test", displayName: "user@example.test" },
  challenge: "Y2hhbGxlbmdl",
  pubKeyCredParams: [{ alg: -7, type: "public-key" }],
};

const REQUEST_OPTIONS: PublicKeyCredentialRequestOptionsJSON = {
  challenge: "Y2hhbGxlbmdl",
  rpId: "example.test",
};

const REGISTRATION: RegistrationResponseJSON = {
  id: "credential-id",
  rawId: "credential-id",
  response: { clientDataJSON: "e30", attestationObject: "e30" },
  type: "public-key",
  clientExtensionResults: {},
};

const AUTHENTICATION: AuthenticationResponseJSON = {
  id: "credential-id",
  rawId: "credential-id",
  response: { clientDataJSON: "e30", authenticatorData: "e30", signature: "e30" },
  type: "public-key",
  clientExtensionResults: {},
};

const CREDENTIAL = {
  id: "credential-id",
  label: "Laptop",
  createdAt: "2026-12-06T10:00:00.000Z",
  lastUsedAt: null,
  transports: ["internal"],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({}));

/** Stubs fetch with a queue of responses, in call order. */
function queueFetch(...responses: Response[]): void {
  const queue = [...responses];
  fetchMock.mockImplementation(async () => queue.shift() ?? jsonResponse({}));
  vi.stubGlobal("fetch", fetchMock);
}

type RecordedCall = { url: string; init: RequestInit | undefined };

function callAt(index: number): RecordedCall {
  const call = fetchMock.mock.calls[index];
  if (call === undefined) throw new Error("missing fetch call " + index);
  return { url: String(call[0]), init: call[1] };
}

function bodyAt(index: number): unknown {
  const { init } = callAt(index);
  return init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown);
}

beforeEach(() => {
  webauthn.browserSupportsWebAuthn.mockReturnValue(true);
  webauthn.platformAuthenticatorIsAvailable.mockResolvedValue(true);
  webauthn.startRegistration.mockResolvedValue(REGISTRATION);
  webauthn.startAuthentication.mockResolvedValue(AUTHENTICATION);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("passkeyErrorMessageKey", () => {
  it("maps every passkey contract code to a catalogue key that exists", () => {
    const codes = [
      "passkey_required",
      "passkey_verification_failed",
      "passkey_disabled",
      "passkey_last_credential",
      "passkey_recovery_invalid",
      "passkey_credential_exists",
      "passkey_only_enabled",
      "passkey_only_disabled",
      "invalid_password",
      "passkey_email_failed",
    ];
    for (const code of codes) {
      const key = passkeyErrorMessageKey(code);
      expect(key.startsWith("auth.passkeys.errors."), code).toBe(true);
      expect(Object.keys(en), key).toContain(key);
    }
  });

  it("never surfaces a raw server code", () => {
    expect(passkeyErrorMessageKey("teapot")).toBe("errors.internal_error");
  });
});

describe("isPasskeyCancellation", () => {
  it("recognizes a dismissed or aborted platform dialog", () => {
    expect(isPasskeyCancellation(Object.assign(new Error("x"), { name: "NotAllowedError" }))).toBe(
      true,
    );
    expect(isPasskeyCancellation(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
  });

  it("does not swallow real failures", () => {
    expect(isPasskeyCancellation(new Error("boom"))).toBe(false);
    expect(isPasskeyCancellation(null)).toBe(false);
    expect(isPasskeyCancellation("cancelled")).toBe(false);
  });
});

describe("isPasskeySupported", () => {
  it("requires WebAuthn and a platform authenticator", async () => {
    await expect(isPasskeySupported()).resolves.toBe(true);

    webauthn.platformAuthenticatorIsAvailable.mockResolvedValue(false);
    await expect(isPasskeySupported()).resolves.toBe(false);
  });

  it("does not probe the platform when the browser has no WebAuthn", async () => {
    webauthn.browserSupportsWebAuthn.mockReturnValue(false);

    await expect(isPasskeySupported()).resolves.toBe(false);
    expect(webauthn.platformAuthenticatorIsAvailable).not.toHaveBeenCalled();
  });

  it("treats a failing capability probe as unsupported", async () => {
    webauthn.platformAuthenticatorIsAvailable.mockRejectedValue(new Error("no secure context"));

    await expect(isPasskeySupported()).resolves.toBe(false);
  });
});

describe("registerPasskey", () => {
  it("posts the options, prompts with them and sends the label with the response", async () => {
    queueFetch(
      jsonResponse({ options: CREATION_OPTIONS }),
      jsonResponse({ credential: CREDENTIAL }),
    );

    await expect(registerPasskey("Laptop")).resolves.toEqual({ status: "ok", value: CREDENTIAL });

    expect(callAt(0)).toMatchObject({ url: "/api/auth/passkey/register/options" });
    expect(callAt(0).init?.method).toBe("POST");
    expect(webauthn.startRegistration).toHaveBeenCalledWith({ optionsJSON: CREATION_OPTIONS });
    expect(callAt(1).url).toBe("/api/auth/passkey/register/verify");
    expect(bodyAt(1)).toEqual({ response: REGISTRATION, label: "Laptop" });
  });

  it("omits the label when the user did not name the passkey", async () => {
    queueFetch(
      jsonResponse({ options: CREATION_OPTIONS }),
      jsonResponse({ credential: CREDENTIAL }),
    );

    await registerPasskey();

    expect(bodyAt(1)).toEqual({ response: REGISTRATION });
  });

  it("returns cancelled and never verifies when the user dismisses the dialog", async () => {
    queueFetch(jsonResponse({ options: CREATION_OPTIONS }));
    webauthn.startRegistration.mockRejectedValue(
      Object.assign(new Error("cancelled"), { name: "NotAllowedError" }),
    );

    await expect(registerPasskey()).resolves.toEqual({ status: "cancelled" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports a disabled feature on 404 without an error message", async () => {
    queueFetch(jsonResponse({ code: "not_found" }, 404));

    await expect(registerPasskey()).resolves.toEqual({ status: "disabled" });
    expect(webauthn.startRegistration).not.toHaveBeenCalled();
  });

  it("maps a server refusal to its catalogue key", async () => {
    queueFetch(jsonResponse({ code: "passkey_credential_exists" }, 409));

    await expect(registerPasskey()).resolves.toEqual({
      status: "error",
      messageKey: "auth.passkeys.errors.passkey_credential_exists",
    });
  });

  it("collapses an unexpected prompt failure to the generic error", async () => {
    queueFetch(jsonResponse({ options: CREATION_OPTIONS }));
    webauthn.startRegistration.mockRejectedValue(new Error("broken authenticator"));

    await expect(registerPasskey()).resolves.toEqual({
      status: "error",
      messageKey: "errors.internal_error",
    });
  });
});

describe("loginWithPasskey", () => {
  it("posts the options, prompts with them and verifies the assertion", async () => {
    queueFetch(jsonResponse({ options: REQUEST_OPTIONS }), jsonResponse({ user: { id: "u1" } }));

    await expect(loginWithPasskey()).resolves.toEqual({
      status: "ok",
      value: { id: "u1" },
    });
    expect(callAt(0).url).toBe("/api/auth/passkey/login/options");
    expect(webauthn.startAuthentication).toHaveBeenCalledWith({ optionsJSON: REQUEST_OPTIONS });
    expect(callAt(1).url).toBe("/api/auth/passkey/login/verify");
    expect(bodyAt(1)).toEqual({ response: AUTHENTICATION });
  });

  it("stays silent on cancellation", async () => {
    queueFetch(jsonResponse({ options: REQUEST_OPTIONS }));
    webauthn.startAuthentication.mockRejectedValue(
      Object.assign(new Error("aborted"), { name: "AbortError" }),
    );

    await expect(loginWithPasskey()).resolves.toEqual({ status: "cancelled" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("hides the feature when login options answer 404", async () => {
    queueFetch(jsonResponse({ code: "not_found" }, 404));

    await expect(loginWithPasskey()).resolves.toEqual({ status: "disabled" });
  });
});

describe("credential management", () => {
  it("lists credentials with a GET", async () => {
    queueFetch(jsonResponse({ credentials: [CREDENTIAL] }));

    await expect(listPasskeys()).resolves.toEqual({ status: "ok", value: [CREDENTIAL] });
    expect(callAt(0).url).toBe("/api/auth/passkey/credentials");
    expect(callAt(0).init?.method).toBeUndefined();
  });

  it("renames by encoded id", async () => {
    queueFetch(jsonResponse({ credential: { ...CREDENTIAL, label: "Work" } }));

    await expect(renamePasskey("a/b", "Work")).resolves.toEqual({
      status: "ok",
      value: { ...CREDENTIAL, label: "Work" },
    });
    expect(callAt(0).url).toBe("/api/auth/passkey/credentials/a%2Fb");
    expect(callAt(0).init?.method).toBe("PATCH");
    expect(bodyAt(0)).toEqual({ label: "Work" });
  });

  it("deletes by encoded id and resolves to ok", async () => {
    queueFetch(jsonResponse({ ok: true }));

    await expect(deletePasskey("credential-id")).resolves.toEqual({
      status: "ok",
      value: undefined,
    });
    expect(callAt(0).url).toBe("/api/auth/passkey/credentials/credential-id");
    expect(callAt(0).init?.method).toBe("DELETE");
  });

  it("treats a missing credential 404 as not found, not as a disabled feature", async () => {
    queueFetch(jsonResponse({ code: "not_found" }, 404));

    await expect(deletePasskey("gone")).resolves.toEqual({
      status: "error",
      messageKey: "errors.not_found",
    });
  });

  it("maps the last-credential guard", async () => {
    queueFetch(jsonResponse({ code: "passkey_last_credential" }, 409));

    await expect(deletePasskey("credential-id")).resolves.toEqual({
      status: "error",
      messageKey: "auth.passkeys.errors.passkey_last_credential",
    });
  });
});

describe("passkey-only", () => {
  it("enables with the password and returns the one-time recovery codes", async () => {
    queueFetch(jsonResponse({ recoveryCodes: ["a", "b"] }));

    await expect(enablePasskeyOnly("hunter2")).resolves.toEqual({
      status: "ok",
      value: ["a", "b"],
    });
    expect(callAt(0).url).toBe("/api/auth/passkey/only");
    expect(bodyAt(0)).toEqual({ password: "hunter2" });
  });

  it("enables without a password for a passkey-only account", async () => {
    queueFetch(jsonResponse({ recoveryCodes: [] }));

    await enablePasskeyOnly();

    expect(bodyAt(0)).toEqual({});
  });

  it("disables with a password or a recovery code, never both empty keys", async () => {
    queueFetch(jsonResponse({ ok: true }));

    await disablePasskeyOnly({ recoveryCode: "code-1" });

    expect(callAt(0).url).toBe("/api/auth/passkey/only/disable");
    expect(bodyAt(0)).toEqual({ recoveryCode: "code-1" });
  });

  it("maps invalid passwords", async () => {
    queueFetch(jsonResponse({ code: "invalid_password" }, 400));

    await expect(disablePasskeyOnly({ password: "wrong" })).resolves.toEqual({
      status: "error",
      messageKey: "auth.passkeys.errors.invalid_password",
    });
  });
});

describe("recovery", () => {
  it("registers a replacement passkey and verifies it separately", async () => {
    queueFetch(jsonResponse({ options: CREATION_OPTIONS }), jsonResponse({ user: { id: "u1" } }));

    const recovery = await recoverWithPasskey("user@example.test", "code-1");
    expect(recovery).toEqual({ status: "ok", value: REGISTRATION });
    expect(callAt(0).url).toBe("/api/auth/passkey/recover/options");
    expect(bodyAt(0)).toEqual({ email: "user@example.test", recoveryCode: "code-1" });
    expect(webauthn.startRegistration).toHaveBeenCalledWith({ optionsJSON: CREATION_OPTIONS });

    if (recovery.status !== "ok") throw new Error("expected a registration response");
    await expect(verifyPasskeyRecovery(recovery.value)).resolves.toEqual({
      status: "ok",
      value: { id: "u1" },
    });
    expect(callAt(1).url).toBe("/api/auth/passkey/recover/verify");
    expect(bodyAt(1)).toEqual({ response: REGISTRATION });
  });

  it("maps an invalid recovery code", async () => {
    queueFetch(jsonResponse({ code: "passkey_recovery_invalid" }, 400));

    await expect(recoverWithPasskey("user@example.test", "wrong")).resolves.toEqual({
      status: "error",
      messageKey: "auth.passkeys.errors.passkey_recovery_invalid",
    });
    expect(webauthn.startRegistration).not.toHaveBeenCalled();
  });
});
describe("email recovery", () => {
  it("reads the public capability slice and hides when the feature is off", async () => {
    queueFetch(jsonResponse({ enforcement: "enrolled", emailRecovery: true }));
    await expect(fetchPasskeyConfig()).resolves.toEqual({
      status: "ok",
      value: { enforcement: "enrolled", emailRecovery: true },
    });

    queueFetch(jsonResponse({ code: "not_found" }, 404));
    await expect(fetchPasskeyConfig()).resolves.toEqual({ status: "disabled" });
  });

  it("requests a recovery link and returns the development link", async () => {
    queueFetch(
      jsonResponse({ sent: true, devLink: "http://localhost/recover/email?token=t" }, 202),
    );
    const result = await requestRecoveryEmail("user@example.test");
    expect(result).toEqual({
      status: "ok",
      value: { sent: true, devLink: "http://localhost/recover/email?token=t" },
    });
    expect(callAt(0).url).toBe("/api/auth/passkey/recover/email");
    expect(bodyAt(0)).toEqual({ email: "user@example.test" });
  });

  it("exchanges the token for registration options and prompts the authenticator", async () => {
    queueFetch(jsonResponse({ options: CREATION_OPTIONS }));
    const result = await startEmailRecovery("token-value");
    expect(result).toEqual({ status: "ok", value: REGISTRATION });
    expect(callAt(0).url).toBe("/api/auth/passkey/recover/email/options");
    expect(bodyAt(0)).toEqual({ token: "token-value" });
    expect(webauthn.startRegistration).toHaveBeenCalledWith({ optionsJSON: CREATION_OPTIONS });
  });

  it("maps a delivery failure to its catalogue key", () => {
    expect(passkeyErrorMessageKey("passkey_email_failed")).toBe(
      "auth.passkeys.errors.email_failed",
    );
  });
});
