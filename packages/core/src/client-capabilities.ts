/**
 * The closed v1 client capability set (SPEC §8.9, D-20261206).
 *
 * Lives in its own module without DOM types so the config schema and the Node analyzer can use
 * the vocabulary without pulling the browser entry into their dependency graph.
 */
export const CLIENT_CAPABILITY_KINDS = [
  "camera",
  "microphone",
  "geolocation",
  "notifications",
  "clipboard-read",
  "clipboard-write",
] as const;

export type ClientCapabilityKind = (typeof CLIENT_CAPABILITY_KINDS)[number];

export function isClientCapabilityKind(value: unknown): value is ClientCapabilityKind {
  return (
    typeof value === "string" && (CLIENT_CAPABILITY_KINDS as readonly string[]).includes(value)
  );
}
