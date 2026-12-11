import { describe, expect, it } from "vitest";

import {
  TOTP_DIGITS,
  TOTP_RECOVERY_CODE_COUNT,
  TOTP_SECRET_BYTES,
  buildOtpauthUri,
  decodeBase32,
  encodeBase32,
  generateTotpRecoveryCodes,
  generateTotpSecret,
  hashTotpRecoveryCode,
  hotpCode,
  matchTotpStep,
  normalizeTotpRecoveryCode,
  normalizeTotpCode,
  totpCode,
  totpCounter,
  verifyTotpCode,
} from "./primitives.ts";

/**
 * RFC 4226/6238 conformance (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * The secret of both RFCs is the ASCII string "12345678901234567890"; RFC 6238 publishes
 * 8-digit SHA-1 codes, so the 6-digit product code is asserted as their last six digits. Getting
 * these wrong would make every real authenticator reject every code the framework accepts.
 */
const RFC_SECRET_ASCII = "12345678901234567890";
const RFC_SECRET = encodeBase32(new TextEncoder().encode(RFC_SECRET_ASCII));
const RFC_KEY = decodeBase32(RFC_SECRET);

if (RFC_KEY === null) throw new Error("test fixture: the RFC secret must decode");

describe("base32", () => {
  it("encodes the RFC 4648 example vectors", () => {
    expect(encodeBase32(new TextEncoder().encode("foobar"))).toBe("MZXW6YTBOI");
    expect(encodeBase32(new TextEncoder().encode("f"))).toBe("MY");
    expect(encodeBase32(new Uint8Array([]))).toBe("");
  });

  it("round-trips random bytes and tolerates lowercase, spaces and padding", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const encoded = encodeBase32(bytes);
    expect(decodeBase32(encoded)).toEqual(bytes);
    expect(decodeBase32(encoded.toLowerCase())).toEqual(bytes);
    expect(decodeBase32(encoded.replace(/(.{4})/g, "$1 ").trim())).toEqual(bytes);
    expect(decodeBase32(encoded + "=")).toEqual(bytes);
  });

  it("rejects a character outside the alphabet", () => {
    expect(decodeBase32("MZXW6YTB0I")).toBeNull();
    expect(decodeBase32("")).toBeNull();
  });

  it("generates a 20-byte secret in unpadded base32", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(decodeBase32(secret)?.length).toBe(TOTP_SECRET_BYTES);
    expect(TOTP_SECRET_BYTES).toBe(20);
    expect(generateTotpSecret()).not.toBe(secret);
  });
});

describe("HOTP (RFC 4226 appendix D)", () => {
  it("matches the published 6-digit values for counters 0-9", async () => {
    const expected = [
      "755224",
      "287082",
      "359152",
      "969429",
      "338314",
      "254676",
      "287922",
      "162583",
      "399871",
      "520489",
    ];
    const actual = await Promise.all(expected.map((_code, counter) => hotpCode(RFC_KEY, counter)));
    expect(actual).toEqual(expected);
  });
});

describe("TOTP (RFC 6238 appendix B, SHA-1)", () => {
  const vectors: readonly (readonly [number, string, string])[] = [
    [59, "94287082", "287082"],
    [1111111109, "07081804", "081804"],
    [1111111111, "14050471", "050471"],
    [1234567890, "89005924", "005924"],
    [2000000000, "69279037", "279037"],
    [20000000000, "65353130", "353130"],
  ];

  it("matches the 8-digit vectors and their 6-digit truncation", async () => {
    // Collected rather than awaited in the loop: the vectors are independent.
    const actual = await Promise.all(
      vectors.map(async ([timeSeconds]) => ({
        eight: await totpCode(RFC_KEY, timeSeconds * 1000, 8),
        six: await totpCode(RFC_SECRET, timeSeconds * 1000),
      })),
    );
    vectors.forEach(([, eightDigits, sixDigits], index) => {
      expect(actual[index]?.eight).toBe(eightDigits);
      expect(actual[index]?.six).toBe(sixDigits);
    });
  });

  it("accepts the previous and next step but not two steps away", async () => {
    const timeMs = 1234567890 * 1000;
    const code = await totpCode(RFC_SECRET, timeMs);
    expect(await verifyTotpCode(RFC_SECRET, code, timeMs)).toBe(true);
    expect(await verifyTotpCode(RFC_SECRET, code, timeMs + 30_000)).toBe(true);
    expect(await verifyTotpCode(RFC_SECRET, code, timeMs - 30_000)).toBe(true);
    expect(await verifyTotpCode(RFC_SECRET, code, timeMs + 60_000)).toBe(false);
    expect(await verifyTotpCode(RFC_SECRET, code, timeMs - 60_000)).toBe(false);
  });

  it("returns the matched step, which is what the replay guard claims", async () => {
    const timeMs = 1234567890 * 1000;
    const code = await totpCode(RFC_SECRET, timeMs);
    expect(await matchTotpStep(RFC_SECRET, code, timeMs)).toBe(totpCounter(timeMs));
    // The neighbouring step matches the same code (the accepted skew) and reports its own index.
    expect(await matchTotpStep(RFC_SECRET, code, timeMs + 30_000)).toBe(
      totpCounter(timeMs + 30_000) - 1,
    );
    expect(await matchTotpStep(RFC_SECRET, code, timeMs + 60_000)).toBeNull();
    expect(await matchTotpStep(RFC_SECRET, "000000", timeMs)).toBeNull();
    expect(await matchTotpStep(RFC_SECRET, "not-a-code", timeMs)).toBeNull();
  });

  it("normalizes separators and rejects malformed input", async () => {
    const timeMs = 1234567890 * 1000;
    const code = await totpCode(RFC_SECRET, timeMs);
    expect(normalizeTotpCode(" 12 34 56 ")).toBe("123456");
    expect(await verifyTotpCode(RFC_SECRET, code.slice(0, 3) + "-" + code.slice(3), timeMs)).toBe(
      true,
    );
    expect(await verifyTotpCode(RFC_SECRET, code.slice(0, 5), timeMs)).toBe(false);
    expect(await verifyTotpCode(RFC_SECRET, "abcdef", timeMs)).toBe(false);
    expect(await verifyTotpCode("not base32!", code, timeMs)).toBe(false);
  });

  it("uses 30-second steps and six digits", async () => {
    expect(TOTP_DIGITS).toBe(6);
    expect(totpCounter(0)).toBe(0);
    expect(totpCounter(29_999)).toBe(0);
    expect(totpCounter(30_000)).toBe(1);
  });
});

describe("otpauth URI", () => {
  it("carries the issuer, the account and the RFC parameters", () => {
    const secret = generateTotpSecret();
    const uri = buildOtpauthUri({ secret, account: "user+tag@example.com" });
    const parsed = new URL(uri);
    expect(parsed.protocol).toBe("otpauth:");
    expect(parsed.host).toBe("totp");
    expect(parsed.pathname).toBe("/Facilis:user%2Btag%40example.com");
    expect(parsed.searchParams.get("secret")).toBe(secret);
    expect(parsed.searchParams.get("issuer")).toBe("Facilis");
    expect(parsed.searchParams.get("algorithm")).toBe("SHA1");
    expect(parsed.searchParams.get("digits")).toBe("6");
    expect(parsed.searchParams.get("period")).toBe("30");
  });
});

describe("recovery codes", () => {
  it("generates ten distinct, high-entropy, grouped codes", () => {
    const codes = generateTotpRecoveryCodes();
    expect(codes).toHaveLength(TOTP_RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
    // 16 base32 symbols per code = 80 bits: far above a guessable value.
    expect(normalizeTotpRecoveryCode(codes[0] ?? "").length).toBe(16);
  });

  it("hashes case- and separator-insensitively so a typed code still matches", async () => {
    const [code = ""] = generateTotpRecoveryCodes(1);
    const hash = await hashTotpRecoveryCode(code);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashTotpRecoveryCode(code.toLowerCase())).toBe(hash);
    expect(await hashTotpRecoveryCode("  " + code.replace(/-/g, " ") + " ")).toBe(hash);
    expect(await hashTotpRecoveryCode(code + "A")).not.toBe(hash);
  });
});
