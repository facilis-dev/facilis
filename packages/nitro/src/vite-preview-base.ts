// Injection of the preview base-path client (D-237, issue #239).
//
// The companion of the D-200 metrics client: apply "serve" means Vite drops it from
// `vite build` entirely, so a production artifact carries neither the script nor a rewrite,
// and it adds no endpoint — security invariant 6 is untouched, not merely satisfied. The
// script is inert outside the preview (it derives an empty base at "/" and wraps nothing),
// so a plain `pnpm dev` still behaves exactly like the deployed app.

import type { Plugin } from "vite";

import { PREVIEW_BASE_CLIENT_SOURCE } from "./preview-base-client.ts";

export const PREVIEW_BASE_PLUGIN_NAME = "facilis:preview-base";

/** Rollback switch: FACILIS_PREVIEW_BASE=0 removes the injected script. */
export function previewBaseRewriteEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.FACILIS_PREVIEW_BASE !== "0";
}

/**
 * Inject the base-path client as an early script of every dev-served HTML document.
 * head-prepend runs it before the app's module scripts, so the app's first request already
 * carries the preview base; the D-200 metrics wrapper composes on top when it is enabled.
 */
export function facilisPreviewBase(env: NodeJS.ProcessEnv = process.env): Plugin {
  const enabled = previewBaseRewriteEnabled(env);
  return {
    name: PREVIEW_BASE_PLUGIN_NAME,
    apply: "serve",
    transformIndexHtml(html) {
      if (!enabled) return html;
      return {
        html,
        tags: [
          {
            tag: "script",
            children: PREVIEW_BASE_CLIENT_SOURCE,
            injectTo: "head-prepend",
          },
        ],
      };
    },
  };
}
