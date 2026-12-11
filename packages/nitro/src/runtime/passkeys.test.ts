import { describe, expect, it } from "vitest";
import type { FacilisHandlerEvent } from "@facilis.dev/core";
import { PasskeyError } from "@facilis.dev/auth";

import {
  PASSKEY_ROUTE_TABLES,
  passkeyErrorResponse,
  passkeyJson,
  passkeyNotFound,
  passkeyUnauthorized,
  resolvePasskeyOrigin,
} from "./passkeys.ts";

function eventWithUrl(
  url: string | undefined,
  headers: Record<string, string> = {},
): FacilisHandlerEvent {
  return {
    context: {},
    req: { headers: new Headers(headers), ...(url === undefined ? {} : { url }) },
  };
}

describe("resolvePasskeyOrigin", () => {
  it("prefers FACILIS_PUBLIC_ORIGIN and discards a preview base path", () => {
    expect(
      resolvePasskeyOrigin(eventWithUrl("http://localhost:5173/api/auth/passkey"), {
        publicOrigin: "https://app.example.com/",
      }),
    ).toBe("https://app.example.com");
    // WebAuthn compares scheme+host+port only: the IDE preview path is not part of the origin.
    expect(
      resolvePasskeyOrigin(eventWithUrl("http://localhost:5173/api/auth/passkey"), {
        publicOrigin: "http://localhost:5173/preview/3000",
      }),
    ).toBe("http://localhost:5173");
  });

  it("falls back to the request URL origin", () => {
    expect(resolvePasskeyOrigin(eventWithUrl("https://app.example.com/api/auth/passkey"), {})).toBe(
      "https://app.example.com",
    );
  });

  it("falls back to Host + x-forwarded-proto when the URL is path-only", () => {
    expect(
      resolvePasskeyOrigin(
        eventWithUrl(undefined, { host: "app.example.com", "x-forwarded-proto": "https" }),
        {},
      ),
    ).toBe("https://app.example.com");
  });

  it("refuses a malformed or non-http origin instead of generating unusable options", () => {
    for (const publicOrigin of ["not a url", "ftp://app.example.com", "https://:443"]) {
      expect(() =>
        resolvePasskeyOrigin(eventWithUrl("http://localhost/x"), { publicOrigin }),
      ).toThrow(PasskeyError);
    }
    expect(() =>
      resolvePasskeyOrigin(eventWithUrl(undefined, { host: "app.example.com;evil" }), {}),
    ).toThrow(/origin/);
  });
});

describe("error mapping", () => {
  it("maps protocol failures onto the decision's contract codes", async () => {
    const cases: Array<[PasskeyError, number, string]> = [
      [new PasskeyError("passkey_verification_failed"), 400, "passkey_verification_failed"],
      [new PasskeyError("passkey_challenge_expired"), 400, "passkey_verification_failed"],
      [new PasskeyError("passkey_challenge_invalid"), 400, "passkey_verification_failed"],
      [new PasskeyError("passkey_credential_unknown"), 400, "passkey_verification_failed"],
      [new PasskeyError("passkey_credential_exists"), 409, "passkey_credential_exists"],
      [new PasskeyError("passkey_last_credential"), 409, "passkey_last_credential"],
      [new PasskeyError("passkey_recovery_invalid"), 400, "passkey_recovery_invalid"],
      [new PasskeyError("passkey_email_failed"), 502, "passkey_email_failed"],
      [new PasskeyError("passkey_only_enabled"), 409, "passkey_only_enabled"],
      [new PasskeyError("passkey_only_disabled"), 409, "passkey_only_disabled"],
      [new PasskeyError("passkey_required"), 400, "passkey_required"],
      [new PasskeyError("invalid_password"), 400, "invalid_password"],
      [new PasskeyError("passkey_user_not_found"), 401, "unauthorized"],
      [new PasskeyError("passkey_misconfigured"), 500, "passkey_misconfigured"],
    ];
    const results = await Promise.all(
      cases.map(async ([error, status, code]) => {
        const response = passkeyErrorResponse(error);
        return {
          status,
          code,
          actualStatus: response.status,
          cacheControl: response.headers.get("cache-control"),
          body: await response.json(),
        };
      }),
    );
    for (const result of results) {
      expect(result.actualStatus).toBe(result.status);
      expect(result.cacheControl).toBe("no-store");
      expect(result.body).toEqual({ code: result.code });
    }
  });

  it("never leaks an unexpected cause", async () => {
    const response = passkeyErrorResponse(new Error("database exploded"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: "internal_error" });
  });

  it("answers 404/401 with the same envelope", async () => {
    expect(await passkeyNotFound().json()).toEqual({ code: "not_found" });
    expect(await passkeyUnauthorized().json()).toEqual({ code: "unauthorized" });
    expect(passkeyJson(200, { ok: true }).headers.get("cache-control")).toBe("no-store");
  });
});

describe("route declarations", () => {
  it("declares every table the namespace touches for the route's dbTables", () => {
    expect(PASSKEY_ROUTE_TABLES).toEqual([
      "users",
      "sessions",
      "auth_passkeys",
      "auth_passkey_challenges",
      "auth_passkey_recovery_codes",
      "auth_passkey_recovery_tokens",
    ]);
  });
});
