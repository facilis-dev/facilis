import { afterEach, describe, expect, it, vi } from "vitest";

/** Only fetch is replaced: the helper logic under test is entirely ours. */
vi.mock("./api.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api.ts")>();
  return { ...actual, api: vi.fn() };
});

import { ApiError, api } from "./api.ts";
import {
  confirmTotpEnrollment,
  disableTotp,
  fetchTotpStatus,
  isTotpChallenge,
  normalizeTotpCodeInput,
  recoverTotpLogin,
  startTotpEnrollment,
  totpErrorMessageKey,
  verifyTotpLogin,
} from "./totp.ts";

afterEach(() => {
  vi.mocked(api).mockReset();
});

describe("totpErrorMessageKey", () => {
  it("maps every TOTP code to its catalogue key", () => {
    expect(totpErrorMessageKey("totp_verification_failed")).toBe(
      "auth.totp.errors.verification_failed",
    );
    expect(totpErrorMessageKey("totp_recovery_invalid")).toBe("auth.totp.errors.recovery_invalid");
    expect(totpErrorMessageKey("totp_enrollment_required")).toBe(
      "auth.totp.errors.enrollment_required",
    );
    expect(totpErrorMessageKey("too_many_requests")).toBe("errors.too_many_requests");
  });

  it("never leaks an unknown code as a translation key", () => {
    expect(totpErrorMessageKey("something_new")).toBe("errors.internal_error");
  });
});

describe("isTotpChallenge", () => {
  it("recognises only the challenge body", () => {
    expect(isTotpChallenge({ mfa: "totp" })).toBe(true);
    expect(isTotpChallenge({ userId: "u1" })).toBe(false);
    expect(isTotpChallenge({ mfa: "other" })).toBe(false);
    expect(isTotpChallenge(null)).toBe(false);
    expect(isTotpChallenge("totp")).toBe(false);
    expect(isTotpChallenge(undefined)).toBe(false);
  });
});

describe("normalizeTotpCodeInput", () => {
  it("keeps at most six digits and drops everything else", () => {
    expect(normalizeTotpCodeInput("123 456")).toBe("123456");
    expect(normalizeTotpCodeInput("123-456")).toBe("123456");
    expect(normalizeTotpCodeInput("1234567")).toBe("123456");
    expect(normalizeTotpCodeInput("abc")).toBe("");
  });
});

describe("status and enrollment", () => {
  it("reads the status and treats a 404 as disabled", async () => {
    vi.mocked(api).mockResolvedValueOnce({ enabled: true, confirmedAt: null });
    expect(await fetchTotpStatus()).toEqual({
      status: "ok",
      value: { enabled: true, confirmedAt: null },
    });
    expect(api).toHaveBeenCalledWith("/api/auth/totp/status", undefined);

    vi.mocked(api).mockRejectedValueOnce(new ApiError("not_found", 404));
    expect(await fetchTotpStatus()).toEqual({ status: "disabled" });
  });

  it("starts enrollment and returns the secret with its URI", async () => {
    const start = { secret: "GEZDGNBVGY3TQOJQ", otpauthUri: "otpauth://totp/x?secret=y" };
    vi.mocked(api).mockResolvedValueOnce(start);
    expect(await startTotpEnrollment()).toEqual({ status: "ok", value: start });
    expect(api).toHaveBeenCalledWith("/api/auth/totp/enroll/start", { method: "POST" });
  });

  it("confirms with a code and unwraps the one-time recovery codes", async () => {
    vi.mocked(api).mockResolvedValueOnce({ recoveryCodes: ["AAAA-BBBB"] });
    expect(await confirmTotpEnrollment("123456")).toEqual({
      status: "ok",
      value: ["AAAA-BBBB"],
    });
    expect(api).toHaveBeenCalledWith("/api/auth/totp/enroll/confirm", {
      method: "POST",
      body: JSON.stringify({ code: "123456" }),
    });

    vi.mocked(api).mockRejectedValueOnce(new ApiError("totp_verification_failed", 400));
    expect(await confirmTotpEnrollment("000000")).toEqual({
      status: "error",
      messageKey: "auth.totp.errors.verification_failed",
    });
  });
});

describe("login steps", () => {
  it("verifies a code and a recovery code without treating 404 as disabled", async () => {
    vi.mocked(api).mockResolvedValueOnce({ user: { id: "u1" } });
    expect(await verifyTotpLogin("123456")).toEqual({ status: "ok", value: undefined });
    expect(api).toHaveBeenCalledWith("/api/auth/totp/verify", {
      method: "POST",
      body: JSON.stringify({ code: "123456" }),
    });

    vi.mocked(api).mockResolvedValueOnce({ user: { id: "u1" } });
    expect(await recoverTotpLogin("AAAA-BBBB")).toEqual({ status: "ok", value: undefined });
    expect(api).toHaveBeenCalledWith("/api/auth/totp/recover", {
      method: "POST",
      body: JSON.stringify({ code: "AAAA-BBBB" }),
    });

    vi.mocked(api).mockRejectedValueOnce(new ApiError("not_found", 404));
    expect(await verifyTotpLogin("123456")).toEqual({
      status: "error",
      messageKey: "errors.not_found",
    });
  });

  it("maps a used recovery code to its catalogue key", async () => {
    vi.mocked(api).mockRejectedValueOnce(new ApiError("totp_recovery_invalid", 400));
    expect(await recoverTotpLogin("AAAA-BBBB")).toEqual({
      status: "error",
      messageKey: "auth.totp.errors.recovery_invalid",
    });
  });
});

describe("disabling", () => {
  it("sends the password and maps a refused re-authentication", async () => {
    vi.mocked(api).mockResolvedValueOnce({ ok: true });
    expect(await disableTotp("correct horse")).toEqual({ status: "ok", value: undefined });
    expect(api).toHaveBeenCalledWith("/api/auth/totp/disable", {
      method: "POST",
      body: JSON.stringify({ password: "correct horse" }),
    });

    vi.mocked(api).mockRejectedValueOnce(new ApiError("invalid_password", 400));
    expect(await disableTotp("wrong")).toEqual({
      status: "error",
      messageKey: "auth.totp.errors.invalid_password",
    });
  });
});
