/**
 * Public surface of the passkey namespace (D-20261206-passkey-authentication).
 *
 * Tables, protocol steps, the passkey-only switch and the password-login helper; the software
 * authenticator in test-support.ts is deliberately absent (tests import the file directly).
 */

export type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";
export { authPasskeyChallenges, authPasskeyRecoveryCodes, authPasskeys } from "./tables.ts";
export type {
  AuthPasskeyChallengeRow,
  AuthPasskeyRecoveryCodeRow,
  AuthPasskeyRow,
  NewAuthPasskeyChallengeRow,
  NewAuthPasskeyRecoveryCodeRow,
  NewAuthPasskeyRow,
} from "./tables.ts";
export { PASSKEY_ERROR_CODES, isPasskeyError, PasskeyError, passkeyErrorCode } from "./errors.ts";
export type { PasskeyErrorCode } from "./errors.ts";
export {
  PASSKEY_CHALLENGE_TTL_MS,
  PASSKEY_LOGIN_TABLES,
  PASSKEY_PURPOSES,
  PASSKEY_RECOVERY_CODE_COUNT,
  PASSKEY_RECOVERY_TABLES,
  passkeyNow,
  runPasskeySystem,
} from "./deps.ts";
export type { PasskeyConfigLike, PasskeyDeps, PasskeyPurpose } from "./deps.ts";
export {
  consumePasskeyChallenge,
  createAuthenticationOptions,
  createRegistrationOptions,
  resolvePasskeyRelyingParty,
} from "./options.ts";
export type {
  ConsumeChallengeInput,
  ConsumedChallenge,
  PasskeyCredentialDescriptor,
  PasskeyOptionsResult,
  PasskeyRelyingParty,
  RegistrationOptionsInput,
} from "./options.ts";
export {
  parseTransports,
  toWebAuthnCredential,
  verifyPasskeyLogin,
  verifyPasskeyRecovery,
  verifyPasskeyRegistration,
} from "./verify.ts";
export type {
  VerifiedPasskeyLogin,
  VerifiedPasskeyRecovery,
  VerifyAuthenticationInput,
  VerifyRecoveryRegistrationInput,
  VerifyRegistrationInput,
} from "./verify.ts";
export {
  deletePasskeyCredential,
  listPasskeyCredentials,
  loadPasskeyDescriptors,
  renamePasskeyCredential,
  summarizePasskeyCredential,
} from "./credentials.ts";
export type { PasskeyCredentialSummary } from "./credentials.ts";
export {
  activatePasskeyOnly,
  consumeRecoveryCode,
  disablePasskeyOnly,
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
  passwordLoginAllowed,
  startPasskeyRecovery,
} from "./recovery.ts";
export type {
  ActivatedPasskeyOnly,
  ActivatePasskeyOnlyInput,
  DisablePasskeyOnlyInput,
  StartPasskeyRecoveryInput,
} from "./recovery.ts";
