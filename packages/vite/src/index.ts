// The full-stack preset (D-20261213 §2): one import names what every full-stack example
// repeated — the Tailwind v4 layer, the framework's Nitro mount and React — plus the
// framework defaults (preset.ts). A project's vite.config.ts keeps only its own overrides.
//
// The order reproduces the examples' own: styling layer, Nitro mount, React.

import { facilis as frameworkPlugin } from "@facilis.dev/nitro/vite";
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
 * The config of a project that mounts Nitro: `npm run dev` and `vite build` read it.
 *
 * facilis() reads the project's Nitro options from facilis.config.ts, so this file never
 * names Nitro itself (SPEC §5.6, Appendix E).
 */
export function facilis(options: FacilisVitePresetOptions = {}): UserConfig {
  return presetConfig([tailwindcss(), ...frameworkPlugin(), react()], options);
}
