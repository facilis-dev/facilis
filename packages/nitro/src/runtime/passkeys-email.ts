import type { FacilisRuntimeConfig } from "@facilis.dev/core";
import { PasskeyError } from "@facilis.dev/auth";

import { isProductionEnvironment } from "./env.ts";
import { runtimeSecret, runtimeString } from "./runtime-values.ts";

/**
 * Delivery of the emailed recovery link (D-20261207-passkey-enforcement-and-email-recovery).
 *
 * The framework still does not own an email service: it reuses the deployment's D-156 webhook
 * (`runtime.emailWebhookUrl` / `_Token`), the same `{ to, subject, text }` contract the email
 * verification flow posts. In development/test a missing webhook is not an error (the route
 * returns the link so a local demo can complete it); in production it is a deployment bug and
 * answers 500 rather than silently dropping the only recovery channel.
 */

export interface PasskeyEmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface PasskeyEmailWebhook {
  readonly url: string;
  readonly token: string | null;
}

/** The configured webhook, or null when the deployment has not set one. */
export function passkeyEmailWebhook(runtime: FacilisRuntimeConfig): PasskeyEmailWebhook | null {
  const url = runtimeString(runtime, "emailWebhookUrl")?.trim();
  if (url === undefined || url.length === 0) return null;
  const token = runtimeSecret(runtime, "emailWebhookToken")?.trim() ?? "";
  return { url, token: token.length === 0 ? null : token };
}

/**
 * Posts one message to the deployment webhook. A non-2xx answer or a transport failure is
 * `passkey_email_failed` (502): the user asked for a link and did not get one, and guessing
 * that it maybe arrived is worse than an explicit operational error.
 */
export async function sendPasskeyEmail(
  runtime: FacilisRuntimeConfig,
  message: PasskeyEmailMessage,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const webhook = passkeyEmailWebhook(runtime);
  if (webhook === null) {
    if (isProductionEnvironment()) {
      throw new PasskeyError(
        "passkey_misconfigured",
        "FACILIS_EMAIL_WEBHOOK_URL is required for passkey email recovery",
      );
    }
    return;
  }

  const headers: Record<string, string> = { "content-type": "application/json" };
  if (webhook.token !== null) headers["authorization"] = `Bearer ${webhook.token}`;

  let response: Response;
  try {
    response = await fetchImpl(webhook.url, {
      method: "POST",
      headers,
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    throw new PasskeyError("passkey_email_failed", "email webhook unreachable", { cause: error });
  }
  if (!response.ok) {
    throw new PasskeyError("passkey_email_failed", `email webhook answered ${response.status}`);
  }
}
