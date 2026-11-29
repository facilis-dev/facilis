// The run manifest the IDE hands the kernel for a project it creates or opens.
//
// This is the runtime contract with `vv-create-project` / `vv-register-project` and the
// preview proxy — not a picker's metadata. The picker's descriptors (label, description,
// loader) live in `facilis/templates.ts` (D-168); what a template IS here is only how it
// runs. Imported projects get a manifest synthesized from their `package.json`
// (project-import.ts).
// The browser-safe subpath, not the root barrel: the barrel reaches @facilis.dev/db
// through route.ts/sudo.ts and would pull Drizzle and node: builtins into this app.
import { EGRESS_ORIGIN_ENV } from "@facilis.dev/core/egress-origin";

export interface ProjectManifest {
  /** Stable id. The kernel uses it to look up a shipped dependency lock, if any. */
  id: string;
  /** Title fallback for the kernel's project registry and the run narration. */
  name: string;
  /** The dev-server port the preview points at. */
  port: number;
  /** File (relative to the project root) opened in the editor after create/open. */
  entry: string;
  /** Install step (skipped automatically if node_modules already exists). */
  install: string;
  /** Dev command run after install. */
  dev: string;
  /** The dev server hot-updates in place (affects the status wording only). */
  hmr: boolean;
  /** An edit restarts the server / reloads the page, so in-page state is lost. */
  reload: boolean;
  /**
   * Preview-proxy contract, not a template feature: the SW must keep the
   * `/preview/<port>/` prefix for ports listed here. The Facilis template does not set
   * it (it is served at the origin root); kept so the preview plumbing stays coherent if
   * an imported project ever needs it.
   */
  keepPreviewPrefix?: boolean;
  /**
   * Environment for the run shell. The kernel spreads an unknown manifest key into the
   * project record and its run shell merges `env` into the dev-server process (D-229).
   */
  env?: Record<string, string>;
}

/** A project template: its run manifest plus every file, keyed by project-relative path. */
export interface ProjectTemplate {
  manifest: ProjectManifest;
  files: Record<string, string>;
}

/** The IDE's own origin, or null when there is no window (tests, boot before DOM). */
function ideOrigin(): string | null {
  if (typeof window === "undefined") return null;
  const origin = window.location?.origin ?? "";
  // An opaque origin ("null", about:blank, file://) names no reachable host.
  return origin === "" || origin === "null" ? null : origin;
}

/**
 * Put the IDE's origin in the manifest's run environment (D-229).
 *
 * The project's dev-only egress bridge rewrites a declared server-side fetch to
 * `<ide-origin>/__facilis/dev/egress/...`, so the dev-server process has to know that
 * origin. The origin is framework-owned: it wins over a template-declared value because a
 * template cannot know which IDE will run it. Never mutates the input; with no window
 * origin (a plain test run) the manifest is returned as-is.
 */
export function withIdeOrigin<T extends ProjectManifest>(manifest: T): T {
  const origin = ideOrigin();
  if (origin === null) return manifest;
  return { ...manifest, env: { ...manifest.env, [EGRESS_ORIGIN_ENV]: origin } };
}
