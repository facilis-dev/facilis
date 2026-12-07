import { z } from "zod";
// The serialized-credential types are re-exported by @facilis.dev/auth: the nitro package does
// not depend on @simplewebauthn/server (the protocol lives in auth alone).
import { normalizeEmail } from "@facilis.dev/auth";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@facilis.dev/auth";
import { parseRequestInput, type FacilisHandlerEvent } from "@facilis.dev/core";

/**
 * Zod validation for the passkey namespace bodies (D-20261206-passkey-authentication).
 *
 * The ceremony payloads are the library's `RegistrationResponseJSON` /
 * `AuthenticationResponseJSON`; the guards check the fields the verifier reads instead of
 * restating its whole DOM-era type, and every body is a strict object so a typo cannot be
 * silently dropped. A rejection is `400 invalid_input`, the framework's code.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A base64url field; bounded so an oversized body cannot reach the verifier. */
function isBase64Url(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 4096;
}

function isRegistrationResponse(value: unknown): value is RegistrationResponseJSON {
  if (!isRecord(value)) return false;
  if (!isBase64Url(value["id"]) || !isBase64Url(value["rawId"])) return false;
  if (value["type"] !== "public-key") return false;
  const response = value["response"];
  if (!isRecord(response)) return false;
  if (!isBase64Url(response["clientDataJSON"])) return false;
  if (!isBase64Url(response["attestationObject"])) return false;
  const transports = response["transports"];
  return (
    transports === undefined ||
    (Array.isArray(transports) && transports.every((entry) => typeof entry === "string"))
  );
}

function isAuthenticationResponse(value: unknown): value is AuthenticationResponseJSON {
  if (!isRecord(value)) return false;
  if (!isBase64Url(value["id"]) || !isBase64Url(value["rawId"])) return false;
  if (value["type"] !== "public-key") return false;
  const response = value["response"];
  if (!isRecord(response)) return false;
  return (
    isBase64Url(response["clientDataJSON"]) &&
    isBase64Url(response["authenticatorData"]) &&
    isBase64Url(response["signature"])
  );
}

export const registrationResponseSchema = z.custom<RegistrationResponseJSON>(
  isRegistrationResponse,
  "invalid registration response",
);

export const authenticationResponseSchema = z.custom<AuthenticationResponseJSON>(
  isAuthenticationResponse,
  "invalid authentication response",
);

export const registerVerifySchema = z.strictObject({
  response: registrationResponseSchema,
  label: z.string().max(64).trim().optional(),
});

export const loginVerifySchema = z.strictObject({
  response: authenticationResponseSchema,
});

export const recoverOptionsSchema = z.strictObject({
  email: z.string().min(3).max(320).email(),
  recoveryCode: z.string().min(1).max(64),
});

export const recoverVerifySchema = registerVerifySchema;

export const enablePasskeyOnlySchema = z.strictObject({
  password: z.string().max(1024).optional(),
});

export const disablePasskeyOnlySchema = z.strictObject({
  password: z.string().max(1024).optional(),
  recoveryCode: z.string().max(64).optional(),
});

export const renameCredentialSchema = z.strictObject({
  label: z.string().max(64).trim(),
});

/** POST /recover/email: canonical form before the lookup, exactly like the login route (D-150). */
export const recoverEmailSchema = z.strictObject({
  email: z.email().transform(normalizeEmail),
});

/** POST /recover/email/options: the single-use token carried by the emailed link. */
export const recoverEmailOptionsSchema = z.strictObject({
  token: z.string().min(16).max(256),
});

export type PasskeyParseResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly response: Response };

/**
 * Reads and validates a JSON body through the framework parser, so the same media-type check
 * and 1 MiB byte cap apply here as on a project route (SEC-09): a framework-owned route must not
 * read an unbounded body. The parser's failure response is returned as-is (415/413/400).
 */
export async function parsePasskeyBody<T>(
  event: FacilisHandlerEvent,
  schema: z.ZodType<T>,
): Promise<PasskeyParseResult<T>> {
  const outcome = await parseRequestInput({ body: schema }, event);
  return outcome.ok ? { ok: true, value: outcome.body } : { ok: false, response: outcome.response };
}
