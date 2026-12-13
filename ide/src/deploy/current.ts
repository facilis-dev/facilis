// The deployment profile the app runs with (D-063).
//
// The build compiles it in through Vite's define (see ide/vite.deployment.ts), so the
// value is a literal in the bundle: no fetch, no file, and nothing to override from the
// page. Tests and unbundled imports fall back to the open profile.

import type { WritePolicy } from "@facilis.dev/ai";
import { openDeployment } from "./resolve.ts";
import type { ProjectImports, ResolvedDeployment } from "./types.ts";
import { webAccessFor, type WebPolicy } from "./web-policy.ts";

declare const __FACILIS_DEPLOYMENT__: ResolvedDeployment | undefined;
declare const __FACILIS_ENV_VERSION__: string | undefined;
declare const __FACILIS_MINIMUM_PACKAGES__: Record<string, string> | undefined;
declare const __FACILIS_TAILWIND_VERSION__: string | undefined;

export const deployment: ResolvedDeployment =
  typeof __FACILIS_DEPLOYMENT__ !== "undefined" ? __FACILIS_DEPLOYMENT__ : openDeployment();

/** The deployment build's version, written into new projects (APP-UPDATES.md §1). */
export const environmentVersion: string =
  typeof __FACILIS_ENV_VERSION__ !== "undefined" ? __FACILIS_ENV_VERSION__ : "0.0.0";

/**
 * The released @facilis.dev/* versions this build requires, per package (D-164, D-166/D-198).
 *
 * Compiled from each package's own package.json at build time: new projects pin each
 * dependency to its package's exact version, and the boot gate refuses pins below these
 * minimums.
 * Versions may diverge — there is no lockstep number. The empty fallback only covers an
 * unbundled import; every Vite path (dev, build, Vitest) compiles the table in.
 */
export const frameworkPackageMinimums: Record<string, string> =
  typeof __FACILIS_MINIMUM_PACKAGES__ !== "undefined" ? __FACILIS_MINIMUM_PACKAGES__ : {};

/**
 * The Tailwind version a generated project pins its `@tailwindcss/oxide-wasm32-wasi` binding to
 * (D-090): the version `@facilis.dev/frontend` owns and `@facilis.dev/vite` compiles
 * (D-20261213 §6). Compiled at build time like the minimum table, so the template no longer
 * reads the example's devDependency — one number, checked for drift where it is read.
 */
export const tailwindVersion: string =
  typeof __FACILIS_TAILWIND_VERSION__ !== "undefined" ? __FACILIS_TAILWIND_VERSION__ : "";

export const isManaged: boolean = deployment.profile === "managed";

/** Rule 11's writable set for this build (D-167): a managed build keeps the strict six
 * roots, an open build accepts the whole project minus the install/VCS/IDE/instruction
 * surfaces. */
export const aiWritePolicy: WritePolicy = isManaged ? "managed" : "open";

/** Whether a project may enter the IDE through this path (MANAGED-DEPLOYMENT.md §8). */
export function importAllowed(d: ResolvedDeployment, kind: keyof ProjectImports): boolean {
  return d.projects.imports[kind];
}

/** Whether a project may be published back to a git host (D-078). */
export function pushAllowed(d: ResolvedDeployment): boolean {
  return d.projects.exports.git;
}

/** Where the git proxy lives, or null when this build compiled real git out (D-079). */
export function gitProxyConfigured(d: ResolvedDeployment): string | null {
  return d.projects.gitProxy;
}

/** The GitHub OAuth app for the device flow, or null when users paste a token (D-082). */
export function githubOAuthClientId(d: ResolvedDeployment): string | null {
  return d.projects.gitOAuth.githubClientId;
}

/** The web tools' reach (D-175): null when this build has no web family. */
export const webAccess: WebPolicy | null = webAccessFor(deployment);

/** AI is available unless the deployment turned it off. */
export function aiAvailable(d: ResolvedDeployment): boolean {
  return d.ai.mode !== "off";
}

/** In a managed build an empty allowlist means "no skills", not "all skills". */
export function skillAllowed(d: ResolvedDeployment, skillId: string): boolean {
  return d.profile !== "managed" || d.skills.allow.includes(skillId);
}
