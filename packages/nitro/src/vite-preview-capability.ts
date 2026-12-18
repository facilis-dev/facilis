// The preview client-capability surface on the app's dev server (D-20261206, #310): the
// preview document answers a Permissions-Policy header derived from the declared project
// policy, and the dev-only runtime that forwards capability outcomes to the Studio is
// injected. apply "serve" keeps both out of every production build, so deployment headers
// remain out of scope (epic #312 non-goal).

import type { Analysis } from "@facilis.dev/analyze";
import type { Plugin, ViteDevServer } from "vite";

import { PREVIEW_CAPABILITY_CLIENT_SOURCE } from "./preview-capability-client.ts";
import { previewPermissionsPolicy } from "./preview-permissions-policy.ts";

export const PREVIEW_CAPABILITY_PLUGIN_NAME = "facilis:preview-capability";
const VIRTUAL_CLIENT_ID = "virtual:facilis-preview-capability";
const RESOLVED_CLIENT_ID = "\0" + VIRTUAL_CLIENT_ID;
// Vite unwraps the /@id/__x00__ form to the \0-prefixed id; resolve both so the injected
// tag works whether Vite normalizes the URL before asking the plugin chain.
const PREFIXED_CLIENT_URL = "/@id/__x00__" + VIRTUAL_CLIENT_ID;
const PERMISSIONS_POLICY_HEADER = "Permissions-Policy";

/** Only a document navigation carries the header; API and asset responses stay untouched. */
function isDocumentRequest(req: { method?: string; headers: { accept?: string } }): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const accept = req.headers.accept;
  return typeof accept === "string" && accept.includes("text/html");
}

function declaredClientKinds(analysis: Analysis | undefined): readonly string[] {
  return analysis?.surface.client.declared.map((entry) => entry.kind) ?? [];
}

/**
 * Inject the capability runtime and answer the preview document's Permissions-Policy. The
 * header is recomputed per request from the cached analyzer facts, so a config edit that
 * re-analyzes the project is reflected without restarting the dev server.
 */
export function facilisPreviewCapability(getAnalysis: () => Analysis | undefined): Plugin {
  return {
    name: PREVIEW_CAPABILITY_PLUGIN_NAME,
    apply: "serve",
    config() {
      // The runtime imports the browser subpath; pre-bundling it avoids a late discovery
      // reload on the preview's first document load.
      return { optimizeDeps: { include: ["@facilis.dev/core/client"] } };
    },
    resolveId(id) {
      if (id === VIRTUAL_CLIENT_ID || id === PREFIXED_CLIENT_URL) return RESOLVED_CLIENT_ID;
      return null;
    },
    load(id) {
      if (id === RESOLVED_CLIENT_ID) return PREVIEW_CAPABILITY_CLIENT_SOURCE;
      return null;
    },
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          {
            tag: "script",
            attrs: { type: "module", src: PREFIXED_CLIENT_URL },
            injectTo: "head-prepend",
          },
        ],
      };
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        if (isDocumentRequest(req)) {
          res.setHeader(
            PERMISSIONS_POLICY_HEADER,
            previewPermissionsPolicy(declaredClientKinds(getAnalysis())),
          );
        }
        next();
      });
    },
  };
}
