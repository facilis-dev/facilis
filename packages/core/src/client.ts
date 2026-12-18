import { isClientCapabilityKind, type ClientCapabilityKind } from "./client-capabilities.ts";

export {
  CLIENT_CAPABILITY_KINDS,
  isClientCapabilityKind,
  type ClientCapabilityKind,
} from "./client-capabilities.ts";

/** Permission state returned by `getClientCapabilityState` (SPEC §8.9). */
export type ClientCapabilityState = "granted" | "denied" | "prompt" | "unsupported";

/** Outcome of one capability request; the runtime report uses the same vocabulary. */
export const CLIENT_CAPABILITY_OUTCOMES = [
  "granted",
  "denied",
  "dismissed",
  "unsupported",
] as const;
export type ClientCapabilityOutcome = (typeof CLIENT_CAPABILITY_OUTCOMES)[number];

/** The value a successful `request` callback resolves with for each v1 kind. */
export interface ClientCapabilityValueMap {
  camera: MediaStream;
  microphone: MediaStream;
  geolocation: GeolocationPosition;
  notifications: NotificationPermission;
  "clipboard-read": string;
  "clipboard-write": void;
}
export type ClientCapabilityValue<K extends ClientCapabilityKind> = ClientCapabilityValueMap[K];

/** What `requestClientCapability` resolves to (SPEC §8.9). */
export type ClientCapabilityResult<T> =
  | { readonly outcome: "granted"; readonly value: T }
  | { readonly outcome: "denied" | "dismissed" | "unsupported" };

/** Session-only report for one DSL invocation, branded so app code cannot forge it. */
export interface ClientCapabilityReport {
  readonly kind: ClientCapabilityKind;
  readonly outcome: ClientCapabilityOutcome;
  readonly reason: string;
  readonly at: string;
}

export const CLIENT_CAPABILITY_ERROR_CODES = [
  "client_capability_reason_missing",
  "client_capability_unsupported",
  "client_capability_failed",
] as const;
export type ClientCapabilityErrorCode = (typeof CLIENT_CAPABILITY_ERROR_CODES)[number];

export class ClientCapabilityError extends Error {
  readonly code: ClientCapabilityErrorCode;

  constructor(code: ClientCapabilityErrorCode, message: string) {
    super(message);
    this.name = "ClientCapabilityError";
    this.code = code;
  }
}

export interface RequestClientCapabilityOptions<T> {
  /** Non-empty; must equal the project policy reason for this kind (SPEC §8.9). */
  readonly reason: string;
  /** The real browser request, e.g. `() => navigator.mediaDevices.getUserMedia(...)`. */
  readonly request: () => Promise<T> | T;
}

type ClientCapabilityListener = (report: ClientCapabilityReport) => void;
type NavigatorLike = Partial<Navigator>;

// Branding lives in a module-private WeakSet: app code can construct any object, but only
// reports produced by this module are trusted by `isFacilisClientCapabilityOutcome`.
const reports = new WeakSet<object>();
const listeners = new Set<ClientCapabilityListener>();

/** Subscribe to the session-only outcome channel; the returned function unsubscribes. */
export function observeClientCapabilityOutcomes(listener: ClientCapabilityListener): () => void {
  if (typeof listener !== "function") {
    throw new TypeError("observeClientCapabilityOutcomes expects a callback");
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True only for reports created by this module, never for a structurally equal forgery. */
export function isFacilisClientCapabilityOutcome(value: unknown): value is ClientCapabilityReport {
  return typeof value === "object" && value !== null && reports.has(value);
}

function emitOutcome(
  kind: ClientCapabilityKind,
  outcome: ClientCapabilityOutcome,
  reason: string,
): void {
  const report: ClientCapabilityReport = Object.freeze({
    kind,
    outcome,
    reason,
    at: new Date().toISOString(),
  });
  reports.add(report);
  for (const listener of Array.from(listeners)) {
    try {
      listener(report);
    } catch {
      // A reporting consumer must never turn a request into a failure.
    }
  }
}

function browserNavigator(): NavigatorLike | undefined {
  return typeof navigator === "undefined" ? undefined : (navigator as NavigatorLike);
}

/** Whether the browser exposes the API for `kind`; checked before any prompt. */
function capabilityApiAvailable(kind: ClientCapabilityKind): boolean {
  const nav = browserNavigator();
  switch (kind) {
    case "camera":
    case "microphone":
      return typeof nav?.mediaDevices?.getUserMedia === "function";
    case "geolocation":
      return typeof nav?.geolocation?.getCurrentPosition === "function";
    case "notifications":
      return (
        typeof Notification !== "undefined" &&
        typeof (Notification as Partial<typeof Notification>).requestPermission === "function"
      );
    case "clipboard-read":
      return (
        typeof nav?.clipboard?.read === "function" || typeof nav?.clipboard?.readText === "function"
      );
    case "clipboard-write":
      return (
        typeof nav?.clipboard?.write === "function" ||
        typeof nav?.clipboard?.writeText === "function"
      );
  }
}

/** Permission state for `kind`; `unsupported` when permissions or the API is absent. */
export async function getClientCapabilityState(
  kind: ClientCapabilityKind,
): Promise<ClientCapabilityState> {
  if (!isClientCapabilityKind(kind)) {
    throw new ClientCapabilityError(
      "client_capability_unsupported",
      `Unknown client capability kind "${String(kind)}"`,
    );
  }
  const nav = browserNavigator();
  if (typeof nav?.permissions?.query !== "function") return "unsupported";
  try {
    // The DOM lib's PermissionName lags a few v1 permission names the browser accepts.
    const status = await nav.permissions.query({ name: kind as PermissionName });
    switch (status.state) {
      case "granted":
      case "denied":
      case "prompt":
        return status.state;
      default:
        return "unsupported";
    }
  } catch {
    return "unsupported";
  }
}

/**
 * A browser permission denial, including a Permissions-Policy block. MediaDevices, Geolocation
 * and Clipboard cannot distinguish a dismissal from a denial, so both surface as `denied`
 * (D-20261206 §6).
 */
function permissionDenied(error: unknown, kind: ClientCapabilityKind): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { name?: unknown; code?: unknown };
  if (
    candidate.name === "NotAllowedError" ||
    candidate.name === "PermissionDeniedError" ||
    candidate.name === "SecurityError"
  ) {
    return true;
  }
  // GeolocationPositionError reports PERMISSION_DENIED as the numeric code.
  return kind === "geolocation" && candidate.code === 1;
}

/**
 * Run the browser request for `kind` inside the declared-surface DSL (SPEC §8.9).
 *
 * Malformed declarations throw synchronously before any prompt; a missing browser API resolves
 * `unsupported` without calling `request`; permission failures resolve with the outcome and
 * emit exactly one report; technical failures reject with the original browser error.
 */
export function requestClientCapability<T>(
  kind: ClientCapabilityKind,
  options: RequestClientCapabilityOptions<T>,
): Promise<ClientCapabilityResult<T>> {
  if (!isClientCapabilityKind(kind)) {
    throw new ClientCapabilityError(
      "client_capability_unsupported",
      `Unknown client capability kind "${String(kind)}"`,
    );
  }
  const reason = options?.reason;
  if (typeof reason !== "string" || reason.trim().length === 0) {
    throw new ClientCapabilityError(
      "client_capability_reason_missing",
      `Client capability "${kind}" needs a non-empty reason (SPEC §8.9)`,
    );
  }
  if (typeof options?.request !== "function") {
    throw new ClientCapabilityError(
      "client_capability_failed",
      `Client capability "${kind}" needs a request callback (SPEC §8.9)`,
    );
  }
  if (!capabilityApiAvailable(kind)) {
    emitOutcome(kind, "unsupported", reason);
    return Promise.resolve({ outcome: "unsupported" });
  }
  return runRequest(kind, reason, options.request);
}

async function runRequest<T>(
  kind: ClientCapabilityKind,
  reason: string,
  request: () => Promise<T> | T,
): Promise<ClientCapabilityResult<T>> {
  let value: T;
  try {
    value = await request();
  } catch (error) {
    if (!permissionDenied(error, kind)) throw error;
    emitOutcome(kind, "denied", reason);
    return { outcome: "denied" };
  }
  // Notification.requestPermission resolves a permission string instead of throwing.
  if (kind === "notifications" && typeof value === "string") {
    if (value === "default") {
      emitOutcome(kind, "dismissed", reason);
      return { outcome: "dismissed" };
    }
    if (value === "denied") {
      emitOutcome(kind, "denied", reason);
      return { outcome: "denied" };
    }
  }
  emitOutcome(kind, "granted", reason);
  return { outcome: "granted", value };
}
