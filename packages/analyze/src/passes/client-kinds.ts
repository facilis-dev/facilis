/**
 * The v1 browser capability API mapping (D-20261206, SPEC §8.9).
 *
 * Kept separate from the scanner so the mapping is one readable table: every prompting API,
 * the permissions query, and the documented phase-2 extension path. Paths are spelled as the
 * resolved client chain (aliases are resolved by the scanner before this lookup).
 */
import { isClientCapabilityKind } from "@facilis.dev/core/client-capabilities";
import type { ClientCapabilityKind } from "../types-surface.ts";

export { isClientCapabilityKind };

export const CLIENT_DSL_SPECIFIER = "@facilis.dev/core/client";
export const CLIENT_DSL_IMPORT = "requestClientCapability";

export const GET_USER_MEDIA_PATH = "navigator.mediaDevices.getUserMedia";
export const PERMISSIONS_QUERY_PATH = "navigator.permissions.query";

/** Prompting APIs with a single v1 kind. */
export const PROMPTING_PATHS: Readonly<Record<string, ClientCapabilityKind>> = {
  "navigator.geolocation.getCurrentPosition": "geolocation",
  "navigator.geolocation.watchPosition": "geolocation",
  "Notification.requestPermission": "notifications",
  "navigator.clipboard.read": "clipboard-read",
  "navigator.clipboard.readText": "clipboard-read",
  "navigator.clipboard.write": "clipboard-write",
  "navigator.clipboard.writeText": "clipboard-write",
};

/** Permission names accepted by `navigator.permissions.query` in the v1 set. */
export const PERMISSION_NAME_KINDS: Readonly<Record<string, ClientCapabilityKind>> = {
  camera: "camera",
  microphone: "microphone",
  geolocation: "geolocation",
  notifications: "notifications",
  "clipboard-read": "clipboard-read",
  "clipboard-write": "clipboard-write",
};

/**
 * Prompting APIs outside the closed v1 set: reported as `unknown` with the extension kind
 * named in the diagnostic (D-20261206, SPEC §8.9).
 */
export const PHASE2_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ["navigator.mediaDevices.getDisplayMedia", "display-capture"],
  ["navigator.wakeLock.request", "wake-lock"],
  ["navigator.requestMIDIAccess", "midi"],
  ["navigator.usb", "usb"],
  ["navigator.serial", "serial"],
  ["navigator.bluetooth", "bluetooth"],
];

export interface ClientPath {
  readonly path: string;
}

export interface DynamicClientPath {
  readonly dynamic: string;
}

export type ResolvedClientPath = ClientPath | DynamicClientPath | undefined;

export function isClientRoot(path: string): boolean {
  return (
    path === "navigator" ||
    path.startsWith("navigator.") ||
    path === "Notification" ||
    path.startsWith("Notification.")
  );
}

export function phase2KindOf(path: string): string | null {
  for (const [prefix, kind] of PHASE2_PREFIXES) {
    if (path === prefix || path.startsWith(prefix + ".")) return kind;
  }
  return null;
}
