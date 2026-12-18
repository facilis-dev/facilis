// Browser-safe entry point for the client capability surface (SPEC §8.9, D-20261206).
// Kept out of `index.ts` so its DOM types never leak into server, analyzer or test code.
export {
  CLIENT_CAPABILITY_ERROR_CODES,
  CLIENT_CAPABILITY_KINDS,
  CLIENT_CAPABILITY_OUTCOMES,
  ClientCapabilityError,
  getClientCapabilityState,
  isClientCapabilityKind,
  isFacilisClientCapabilityOutcome,
  observeClientCapabilityOutcomes,
  requestClientCapability,
} from "./client.ts";
export type {
  ClientCapabilityErrorCode,
  ClientCapabilityKind,
  ClientCapabilityOutcome,
  ClientCapabilityReport,
  ClientCapabilityResult,
  ClientCapabilityState,
  ClientCapabilityValue,
  ClientCapabilityValueMap,
  RequestClientCapabilityOptions,
} from "./client.ts";
