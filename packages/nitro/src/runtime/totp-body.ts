import { z } from "zod";
import { parseRequestInput, type FacilisHandlerEvent } from "@facilis.dev/core";

/**
 * Zod validation for the TOTP namespace bodies
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * Every body is a strict object so a typo cannot be silently dropped and a rejection is the
 * framework's 400 invalid_input. A six-digit code is the product surface; the separators a user
 * may type are stripped by the primitive, so the bound only stops an oversized field.
 */

/** A TOTP code as typed: up to 16 characters so "123 456" and "123-456" both reach verify. */
const totpCodeSchema = z.string().trim().min(6).max(16);

/** A recovery code is base32-ish groups; generous bounds, the hash decides the match. */
const recoveryCodeSchema = z.string().trim().min(4).max(64);

export const enrollConfirmSchema = z.strictObject({ code: totpCodeSchema });

export const verifyTotpSchema = z.strictObject({ code: totpCodeSchema });

export const recoverTotpSchema = z.strictObject({ code: recoveryCodeSchema });

/**
 * Disabling re-authenticates with the current password. The value is bounded like the login
 * route's, and an empty string is invalid input rather than a failed comparison.
 */
export const disableTotpSchema = z.strictObject({ password: z.string().min(1).max(1024) });

export type TotpParseResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly response: Response };

/**
 * Reads and validates a JSON body through the framework parser, so the same media-type check
 * and 1 MiB byte cap apply here as on a project route (SEC-09).
 */
export async function parseTotpBody<T>(
  event: FacilisHandlerEvent,
  schema: z.ZodType<T>,
): Promise<TotpParseResult<T>> {
  const outcome = await parseRequestInput({ body: schema }, event);
  return outcome.ok ? { ok: true, value: outcome.body } : { ok: false, response: outcome.response };
}
