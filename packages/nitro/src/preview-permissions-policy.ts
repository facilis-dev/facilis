// The preview document's Permissions-Policy header (D-20261206, SPEC §8.9). It is derived
// from the declared project policy only and fail-closed for every v1 capability the project
// did not declare. Deployment headers stay out of scope (epic #312 non-goal).

import { CLIENT_CAPABILITY_KINDS } from "@facilis.dev/core/client-capabilities";

/** `camera=(self), microphone=(), ...` for the preview document response. */
export function previewPermissionsPolicy(declaredKinds: readonly string[]): string {
  const declared = new Set(declaredKinds);
  return CLIENT_CAPABILITY_KINDS.map(
    (kind) => kind + "=" + (declared.has(kind) ? "(self)" : "()"),
  ).join(", ");
}
