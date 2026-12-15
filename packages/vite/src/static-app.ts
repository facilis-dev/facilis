// The static preset (D-168/D-202): the framework defaults and the Tailwind v4 + React pair,
// without the Nitro mount — a static template has no server, db or facilis.config.ts.
//
// The build-time prerender pass stays the project's own plugin, passed in `plugins`: its
// allowlist is the project's declaration, analyzed statically
// (packages/analyze/src/passes/prerender-vite.ts) and edited by the IDE
// (ide/src/facilis/prerender-declaration.ts), so it must keep the `prerender({ routes })`
// shape that surface reads.

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { UserConfig } from "vite";

import { presetConfig, type FacilisVitePresetOptions } from "./preset.ts";

export {
  DEV_ALLOWED_HOSTS,
  VITE_CACHE_DIR,
  VITE_DEV_PORT,
  type FacilisVitePresetOptions,
} from "./preset.ts";

/**
 * The config of a frontend-only project: `npm run dev` and `vite build` read it.
 *
 * @example
 * ```ts
 * import { prerender } from "@facilis.dev/nitro/prerender";
 * import { staticApp } from "@facilis.dev/vite/static";
 *
 * export default staticApp({
 *   plugins: [prerender({ routes: ["/", "/about"], origin: "https://example.com" })],
 * });
 * ```
 */
export function staticApp(options: FacilisVitePresetOptions = {}): UserConfig {
  return presetConfig([tailwindcss(), react()], options);
}
