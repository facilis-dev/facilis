/**
 * Public surface of the TOTP namespace
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * Tables, the RFC 6238 primitives (with their vectors in primitives.test.ts), enrollment, the
 * password-login gate and the two anonymous challenge steps.
 */

export { authTotpChallenges, authTotpCredentials, authTotpRecoveryCodes } from "./tables.ts";
export type {
  AuthTotpChallengeRow,
  AuthTotpCredentialRow,
  AuthTotpRecoveryCodeRow,
  NewAuthTotpChallengeRow,
  NewAuthTotpCredentialRow,
  NewAuthTotpRecoveryCodeRow,
} from "./tables.ts";
export { TOTP_ERROR_CODES, isTotpError, TotpError, totpErrorCode } from "./errors.ts";
export type { TotpErrorCode } from "./errors.ts";
export {
  TOTP_CHALLENGE_TTL_MS,
  TOTP_ENFORCEMENTS,
  TOTP_ENROLLMENT_TABLES,
  TOTP_LOGIN_TABLES,
  TOTP_RECOVERY_TABLES,
  runTotpSystem,
  totpNow,
} from "./deps.ts";
export type { TotpConfigLike, TotpDeps, TotpEnforcement } from "./deps.ts";
export {
  TOTP_DIGITS,
  TOTP_ISSUER,
  TOTP_RECOVERY_CODE_COUNT,
  TOTP_SECRET_BYTES,
  TOTP_STEP_SECONDS,
  TOTP_WINDOW_STEPS,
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
export {
  confirmTotpEnrollment,
  disableTotp,
  hasConfirmedTotp,
  loadTotpCredential,
  startTotpEnrollment,
  totpStatus,
} from "./enrollment.ts";
export type {
  ConfirmedTotpEnrollment,
  ConfirmTotpEnrollmentInput,
  DisableTotpInput,
  TotpEnrollmentStart,
  TotpStatus,
} from "./enrollment.ts";
export {
  beginTotpChallenge,
  consumeTotpChallenge,
  loadChallengeUser,
  loadTotpChallenge,
  totpLoginGate,
} from "./login.ts";
export type { LoadedTotpChallenge, TotpLoginGate } from "./login.ts";
export { recoverWithRecoveryCode, verifyTotpLogin } from "./verify.ts";
export type { TotpVerifyInput, VerifiedTotpLogin } from "./verify.ts";
