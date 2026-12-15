import type { RegistrationResponseJSON } from "@facilis.dev/auth/browser";
import { call, promptRegistration, registrationOptions, type PasskeyResult } from "./passkeys.ts";

/**
 * Email recovery and the public policy slice (D-20261207): split from ./passkeys.ts so both
 * modules stay under the production file limit. The helpers reuse the core client's result
 * envelope and error mapping, so a page handles every passkey failure the same way.
 */

/** The anonymous capability slice the login and recovery pages read. */
export interface PasskeyPublicConfig {
  enforcement: "off" | "enrolled" | "all";
  emailRecovery: boolean;
}

/** "disabled" means the feature (or just the email channel) is off: the UI hides itself. */
export function fetchPasskeyConfig(): Promise<PasskeyResult<PasskeyPublicConfig>> {
  return call<PasskeyPublicConfig>("/config");
}

export interface RecoveryEmailRequest {
  sent: true;
  /** Development only, with no webhook configured: the link the deployment would have mailed. */
  devLink?: string;
}

/**
 * Asks the deployment to mail a single-use recovery link. The server answers the same body for
 * an unknown address, so the UI must not claim that the account exists.
 */
export function requestRecoveryEmail(email: string): Promise<PasskeyResult<RecoveryEmailRequest>> {
  return call("/recover/email", { method: "POST", body: JSON.stringify({ email }) });
}

/**
 * Exchanges the emailed token for registration options and prompts for a new passkey; the token
 * is burned server-side when the options are issued, so a retry needs a new link. Complete the
 * flow with verifyPasskeyRecovery().
 */
export async function startEmailRecovery(
  token: string,
): Promise<PasskeyResult<RegistrationResponseJSON>> {
  const options = await registrationOptions("/recover/email/options", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
  if (options.status !== "ok") return options;
  return promptRegistration(options.value);
}
