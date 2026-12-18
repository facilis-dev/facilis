// Shared preview trust helpers: the bridge's per-boot kernel token and the preview-origin
// rule the DevTools relay, the runtime metrics client and the client-capability transport
// all use (D-132, D-200).

import type { KernelBridge } from "./kernel";

/** The current boot token, read from the bridge's preview URL (never from the app). */
export function kernelTokenOf(bridge: KernelBridge): string | null {
  const url = bridge.sameOriginPreviewUrl(0, "/");
  const match = /[?&]__vv_kernel=([^&#]+)/.exec(url);
  if (match === null) return null;
  try {
    return decodeURIComponent(match[1] as string);
  } catch {
    return null;
  }
}

/** Same trust rule the DevTools relay uses for preview messages (preview-devtools.ts). */
export function trustedOriginPredicate(bridge: KernelBridge): (origin: string) => boolean {
  const here = typeof location !== "undefined" ? location.origin : "";
  return (origin) =>
    bridge.mode === "same-origin" ? origin === here : bridge.isTrustedPreviewOrigin(origin);
}
