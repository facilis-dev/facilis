import { z } from "zod";

/**
 * The auth.totp section of facilis.config.ts
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * TOTP is the second factor for password logins only: a passkey session is already two factors
 * and an SSO login delegates MFA to the IdP, so neither consults this section. It is additive
 * and off by default; a project that omits it keeps today's password-only behaviour.
 *
 * enforcement "required" means a password login for an account without a confirmed credential
 * answers totp_enrollment_required instead of a session; a policy on a disabled feature would
 * be a silent no-op, so the schema refuses it at boot.
 */

export const TOTP_ENFORCEMENTS = ["off", "required"] as const;
export type TotpEnforcement = (typeof TOTP_ENFORCEMENTS)[number];

export interface FacilisTotpConfig {
  /** Serve /api/auth/totp/**; off by default (the starter template turns it on). */
  readonly enabled: boolean;
  /** Who must present a second factor: "off" (opt-in per user) or "required" for every account. */
  readonly enforcement: TotpEnforcement;
}

/** Authored form of auth.totp: every key has the framework default. */
export type FacilisTotpConfigInput = Partial<FacilisTotpConfig>;

export const DEFAULT_TOTP_CONFIG: FacilisTotpConfig = {
  enabled: false,
  enforcement: "off",
};

export const totpConfigSchema: z.ZodType<FacilisTotpConfig> = z
  .strictObject({
    enabled: z.boolean().default(false),
    enforcement: z.enum(TOTP_ENFORCEMENTS).default("off"),
  })
  .refine((value) => value.enabled || value.enforcement === "off", {
    message: "enforcement requires enabled: true",
    path: ["enforcement"],
  })
  .default(() => DEFAULT_TOTP_CONFIG);
