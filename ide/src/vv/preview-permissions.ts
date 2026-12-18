// The preview iframe's Permissions Policy delegation (D-20261206, SPEC §8.9).
//
// The allow attribute is derived from the declared project policy only: a declaration is
// disclosure, never authorization, and an undeclared capability is never listed. The table
// is explicit and typed against the closed v1 set, so adding a kind is a deliberate change
// here as well as in core.

import { isClientCapabilityKind, type ClientCapabilityKind } from "@facilis.dev/core/client";

const PREVIEW_ALLOW_TOKENS: Record<ClientCapabilityKind, string> = {
  camera: "camera",
  microphone: "microphone",
  geolocation: "geolocation",
  notifications: "notifications",
  "clipboard-read": "clipboard-read",
  "clipboard-write": "clipboard-write",
};

/**
 * The `allow` attribute value for the preview iframe, or undefined when no capability is
 * declared (React then omits the attribute). Unknown kinds are dropped and logged; a duplicate
 * kind collapses to one token.
 */
export function permissionsAllow(kinds: readonly string[]): string | undefined {
  const tokens: string[] = [];
  for (const kind of kinds) {
    if (!isClientCapabilityKind(kind)) {
      console.warn(`[preview] ignoring unknown client capability kind "${kind}"`);
      continue;
    }
    const token = PREVIEW_ALLOW_TOKENS[kind];
    if (!tokens.includes(token)) tokens.push(token);
  }
  return tokens.length === 0 ? undefined : tokens.join("; ");
}
