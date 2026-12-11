import { z } from "zod";

/**
 * The `auth.passkeys` section of facilis.config.ts (D-20261206-passkey-authentication,
 * D-20261207-passkey-enforcement-and-email-recovery).
 *
 * Passkeys are an additive framework auth method: a project that omits the section keeps
 * today's password/SSO behaviour. The relying party is derived at request time from
 * `runtime.publicOrigin` (D-224) or the request origin; `rpId` only pins it when a deployment
 * needs a parent domain shared by several origins, and `origins` adds dev/preview origins to
 * the accepted set. Credentials are origin-bound by WebAuthn, so a value that is not an
 * absolute http(s) origin would silently make every generated option unusable.
 *
 * `enforcement` decides who may still use the password. "enrolled" stops the password for any
 * account that already registered a passkey; "all" stops it for everyone, so a deployment also
 * needs a bootstrap route (the email recovery link, or an operator-issued passkey). `emailRecovery`
 * is opt-in because it deliberately lets mailbox control recover an account whose passkey is lost.
 */

export const PASSKEY_ENFORCEMENTS = ["off", "enrolled", "all"] as const;
export type PasskeyEnforcement = (typeof PASSKEY_ENFORCEMENTS)[number];

export interface FacilisPasskeysConfig {
  /** Serve `/api/auth/passkey/**`; off by default (the starter template turns it on). */
  readonly enabled: boolean;
  /** Name the platform shows during registration ("Facilis app"). */
  readonly rpName: string;
  /** Relying-party id; `undefined` derives it from the expected origin's hostname. */
  readonly rpId: string | undefined;
  /** Extra accepted origins (IDE preview, staging); each one is an absolute http(s) origin. */
  readonly origins: readonly string[];
  /** Who must sign in with a passkey: "off", "enrolled" (accounts with a credential) or "all". */
  readonly enforcement: PasskeyEnforcement;
  /** Offer the single-use email recovery link; requires a configured email webhook in production. */
  readonly emailRecovery: boolean;
}

/** Authored form of `auth.passkeys`: every key has the framework default. */
export type FacilisPasskeysConfigInput = Partial<FacilisPasskeysConfig>;

export const DEFAULT_PASSKEYS_CONFIG: FacilisPasskeysConfig = {
  enabled: false,
  rpName: "Facilis app",
  rpId: undefined,
  origins: [],
  enforcement: "off",
  emailRecovery: false,
};

const MAX_RP_NAME_LENGTH = 64;

// A bare DNS hostname: labels of letters/digits/hyphens, no scheme, port, path or wildcard.
const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;

function isBareHostname(value: string): boolean {
  return value.length > 0 && value.length <= 253 && HOSTNAME_PATTERN.test(value);
}

/**
 * A WebAuthn expected origin is exactly scheme + host + port: a path, query, hash or userinfo
 * makes the value impossible to match against `clientData.origin` at verification time.
 */
function isHttpOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return false;
  return true;
}

export const passkeysConfigSchema: z.ZodType<FacilisPasskeysConfig> = z
  .strictObject({
    enabled: z.boolean().default(false),
    rpName: z.string().trim().min(1).max(MAX_RP_NAME_LENGTH).default("Facilis app"),
    rpId: z
      .string()
      .refine(isBareHostname, "rpId must be a bare hostname (no scheme, port or path)")
      .optional()
      // The identity transform keeps the key present (possibly undefined) on the parsed config,
      // so the output matches FacilisPasskeysConfig rather than gaining an optional property.
      .transform((value: string | undefined) => value),
    origins: z
      .array(z.string().refine(isHttpOrigin, "origins entries must be absolute http(s) origins"))
      .readonly()
      .default([]),
    enforcement: z.enum(PASSKEY_ENFORCEMENTS).default("off"),
    emailRecovery: z.boolean().default(false),
  })
  // A policy or a recovery channel on a disabled feature is a silent no-op at runtime: fail at
  // boot instead, where the message names the key the deployment forgot to turn on.
  .refine((value) => value.enabled || value.enforcement === "off", {
    message: "enforcement requires enabled: true",
    path: ["enforcement"],
  })
  .refine((value) => value.enabled || !value.emailRecovery, {
    message: "emailRecovery requires enabled: true",
    path: ["emailRecovery"],
  })
  .default(() => DEFAULT_PASSKEYS_CONFIG);
