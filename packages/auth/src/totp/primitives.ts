import { constantTimeEqual, randomBytes, sha256Hex, webcrypto } from "../crypto.ts";

/**
 * RFC 6238 TOTP primitives (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * Pure functions over bytes and strings: the storage, the routes and the login gate all call
 * these, so the algorithm has exactly one implementation to audit. HMAC-SHA1 is the
 * interoperable choice every authenticator app implements; the code is truncated to six digits
 * over a 30-second step and accepted within one step of skew on either side.
 */

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_SECRET_BYTES = 20;
export const TOTP_WINDOW_STEPS = 1;
export const TOTP_ISSUER = "Facilis";
export const TOTP_RECOVERY_CODE_COUNT = 10;
/** 80 bits of entropy per recovery code, the same class as the passkey recovery codes. */
const RECOVERY_CODE_BYTES = 10;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const CODE_PATTERN = /^[0-9]{6}$/;
const CODE_SEPARATORS = /[\s-]/g;
const BASE32_SEPARATORS = /[\s=-]/g;
const RECOVERY_SEPARATORS = /[^A-Za-z0-9]/g;

/** RFC 4648 base32 without padding: what every authenticator app accepts as a secret key. */
export function encodeBase32(bytes: Uint8Array): string {
  let output = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += BASE32_ALPHABET[(buffer >>> bits) & 31] ?? "";
    }
    // Drop the consumed high bits so the accumulator stays inside the 32-bit bitwise range.
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) output += BASE32_ALPHABET[(buffer << (5 - bits)) & 31] ?? "";
  return output;
}

/** Lenient decode: case-insensitive and tolerant of the spaces/padding a user may paste. */
export function decodeBase32(value: string): Uint8Array | null {
  const cleaned = value.replace(BASE32_SEPARATORS, "").toUpperCase();
  if (cleaned.length === 0) return null;
  let buffer = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (const character of cleaned) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) return null;
    buffer = (buffer << 5) | index;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 0xff);
      buffer &= (1 << bits) - 1;
    }
  }
  return new Uint8Array(bytes);
}

/** A fresh 20-byte secret (160 bits, the RFC 4226 recommendation) as unpadded base32. */
export function generateTotpSecret(): string {
  return encodeBase32(randomBytes(TOTP_SECRET_BYTES));
}

/**
 * WebCrypto's HMAC surface. The framework-wide SubtleCryptoLike in ../crypto.ts models only
 * PBKDF2 and SHA-256 (what password hashing needs), so the HMAC view is declared here instead
 * of widening that contract for one caller.
 */
interface HmacSubtleCrypto {
  importKey(
    format: "raw",
    keyData: Uint8Array,
    algorithm: { readonly name: "HMAC"; readonly hash: "SHA-1" },
    extractable: boolean,
    keyUsages: readonly string[],
  ): Promise<unknown>;
  sign(algorithm: "HMAC", key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
}

async function hmacSha1(key: Uint8Array, message: Uint8Array): Promise<Uint8Array> {
  const subtle = webcrypto().subtle as unknown as HmacSubtleCrypto;
  const imported = await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, [
    "sign",
  ]);
  return new Uint8Array(await subtle.sign("HMAC", imported, message));
}

/** The 8-byte big-endian counter, built by division so values above 2^32 stay exact. */
function counterBytes(counter: number): Uint8Array {
  const bytes = new Uint8Array(8);
  let remaining = Math.max(0, Math.floor(counter));
  for (let index = 7; index >= 0; index -= 1) {
    bytes[index] = remaining % 256;
    remaining = Math.floor(remaining / 256);
  }
  return bytes;
}

/**
 * RFC 4226 HOTP: HMAC-SHA1 over the counter, dynamic truncation, "digits" decimal digits.
 * "digits" is a parameter only so the RFC 6238 vectors (which publish 8-digit codes) can be
 * asserted directly; the product always asks for TOTP_DIGITS.
 */
export async function hotpCode(
  key: Uint8Array,
  counter: number,
  digits: number = TOTP_DIGITS,
): Promise<string> {
  const mac = await hmacSha1(key, counterBytes(counter));
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((mac[offset] ?? 0) & 0x7f) << 24) |
    (((mac[offset + 1] ?? 0) & 0xff) << 16) |
    (((mac[offset + 2] ?? 0) & 0xff) << 8) |
    ((mac[offset + 3] ?? 0) & 0xff);
  return (binary % 10 ** digits).toString().padStart(digits, "0");
}

/** The step index a timestamp belongs to; exported so tests can drive the vector table. */
export function totpCounter(timeMs: number): number {
  return Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS);
}

/** The code for one instant, from a base32 secret or the raw key. */
export async function totpCode(
  secret: string | Uint8Array,
  timeMs: number,
  digits: number = TOTP_DIGITS,
): Promise<string> {
  const key = typeof secret === "string" ? decodeBase32(secret) : secret;
  if (key === null) throw new Error("totp: the secret is not base32");
  return hotpCode(key, totpCounter(timeMs), digits);
}

/** Trims the code a user typed: spaces and dashes are presentation, not secret. */
export function normalizeTotpCode(value: string): string {
  return value.replace(CODE_SEPARATORS, "");
}

/**
 * Verifies a code against the current step and its two neighbours. Every window is compared in
 * constant time and the result is accumulated without an early exit, so the response reveals
 * neither the matching step nor how close a guess was.
 */
export async function verifyTotpCode(
  secret: string,
  code: string,
  timeMs: number,
): Promise<boolean> {
  const normalized = normalizeTotpCode(code);
  if (!CODE_PATTERN.test(normalized)) return false;
  const key = decodeBase32(secret);
  if (key === null) return false;
  const encoder = new TextEncoder();
  const expected = encoder.encode(normalized);
  const current = totpCounter(timeMs);
  let matched = false;
  for (let offset = -TOTP_WINDOW_STEPS; offset <= TOTP_WINDOW_STEPS; offset += 1) {
    const candidate = await hotpCode(key, current + offset);
    matched = constantTimeEqual(encoder.encode(candidate), expected) || matched;
  }
  return matched;
}

/** The otpauth:// URI an authenticator app scans; the issuer names the deployment. */
export function buildOtpauthUri(input: {
  readonly secret: string;
  readonly account: string;
  readonly issuer?: string;
}): string {
  const issuer = input.issuer ?? TOTP_ISSUER;
  const label = encodeURIComponent(issuer) + ":" + encodeURIComponent(input.account);
  const params = new URLSearchParams({
    secret: input.secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return "otpauth://totp/" + label + "?" + params.toString();
}

/** Plaintext recovery codes: high entropy, grouped for transcription, shown exactly once. */
export function generateTotpRecoveryCodes(count: number = TOTP_RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const raw = encodeBase32(randomBytes(RECOVERY_CODE_BYTES)).slice(0, 16);
    codes.push([raw.slice(0, 4), raw.slice(4, 8), raw.slice(8, 12), raw.slice(12, 16)].join("-"));
  }
  return codes;
}

/** Case and separators are not part of the secret, so both sides normalize identically. */
export function normalizeTotpRecoveryCode(value: string): string {
  return value.replace(RECOVERY_SEPARATORS, "").toUpperCase();
}

/** Only the SHA-256 of a recovery code is stored: the plaintext never survives the response. */
export function hashTotpRecoveryCode(code: string): Promise<string> {
  return sha256Hex(normalizeTotpRecoveryCode(code));
}
