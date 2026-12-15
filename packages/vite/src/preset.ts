// The framework defaults a generated project's vite.config.ts repeats (D-20261213 §2), shared
// by the full-stack and the static preset: the dependency optimizer's cache at the project
// root, the "~" alias, port 3000 for the sandbox proxy and the dev vhost allowlist.
//
// A preset returns a plain Vite config object, never a function: a config file imported by
// Node's native ESM loader ("vite --configLoader native", DEV.md §4) then needs no transform
// step of its own, only the explicit .ts extensions this repository already uses.

import { mergeConfig, type PluginOption, type UserConfig } from "vite";

/**
 * The optimizer's cache directory. It must NOT live in node_modules: the VM never mirrors
 * node_modules to OPFS, so a project-root path is what gets restored between boots, while the
 * default node_modules/.vite discards the optimizer's work on every boot.
 */
export const VITE_CACHE_DIR = ".vite-cache";

/** The one dev-server port the sandbox exposes (DEV.md §4). */
export const VITE_DEV_PORT = 3000;

/**
 * Dev-only vhosts. The sandbox exposes dev servers through the facilis.home HTTPS reverse
 * proxy, and Vite 8 rejects unknown Host headers (DEV.md §4); a normal deploy never uses it.
 */
export const DEV_ALLOWED_HOSTS = ["facilis.home", ".facilis.home", "dsh.home"] as const;

export interface FacilisVitePresetOptions {
  /** Project-specific Vite config, merged over the framework defaults. */
  readonly config?: UserConfig;
  /** Project plugins, composed after the preset's own. */
  readonly plugins?: PluginOption;
}

/** The defaults every generated project gets; a project overrides only what it changes. */
function frameworkDefaults(): UserConfig {
  return {
    cacheDir: VITE_CACHE_DIR,
    // "~" is the project root: server routes import "~/facilis.config" and "~/db/schema",
    // while src/ code uses relative imports. Vite is started from the project root by the
    // template's own scripts (scripts.dev = "vite"), so the config's cwd is that root — the
    // preset module cannot answer with `import.meta.url`, which names this package instead.
    resolve: { alias: { "~": process.cwd() } },
    server: {
      port: VITE_DEV_PORT,
      strictPort: true,
      allowedHosts: [...DEV_ALLOWED_HOSTS],
    },
  };
}

/** A preset's config: the framework defaults, the composed plugins, the project's overrides. */
export function presetConfig(
  plugins: readonly PluginOption[],
  options: FacilisVitePresetOptions,
): UserConfig {
  const { plugins: configPlugins, ...config } = options.config ?? {};
  return mergeConfig(frameworkDefaults(), {
    ...config,
    plugins: [...plugins, ...asPluginList(options.plugins), ...asPluginList(configPlugins)],
  } satisfies UserConfig);
}

/** Vite accepts one plugin or a list in the same slot; flatten to one list. */
function asPluginList(value: PluginOption | readonly PluginOption[] | undefined): PluginOption[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? [...value] : [value as PluginOption];
}
