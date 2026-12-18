// The dev-only client-capability preview runtime (D-20261206, #310), injected into a
// generated project's index.html by the facilis Vite plugin in serve mode ONLY.
//
// The Vite plugin serves this as a virtual module, so its import of
// @facilis.dev/core/client resolves to the same module instance the app uses and the
// session-only outcome channel is the one the DSL emits on. The runtime asks the Studio for
// this boot's kernel token (the token never rides in the preview URL, D-132) and forwards
// each outcome with it; only the parent window may hand over the token.

/** Grep marker for the production-artifact check: this string must never appear in a build. */
export const PREVIEW_CAPABILITY_MARKER = "__facilisClientCapability";

export const PREVIEW_CAPABILITY_CLIENT_BODY = String.raw`(() => {
  "use strict";
  var OUTCOME = "facilis:client-capability";
  var HELLO = "facilis:client-capability-hello";
  var INIT = "facilis:client-capability-init";
  if (window.__facilisClientCapability) return;
  window.__facilisClientCapability = { active: true };
  if (!window.parent || window.parent === window) return;
  var token = null;
  function post(message) {
    try { window.parent.postMessage(message, "*"); } catch (e) { /* parent gone */ }
  }
  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || typeof data !== "object") return;
    if (data.type === INIT && typeof data.kernelToken === "string" && data.kernelToken.length > 0) {
      token = data.kernelToken;
    }
  });
  observeClientCapabilityOutcomes(function (report) {
    if (token === null) return;
    post({ type: OUTCOME, kernelToken: token, outcome: report });
  });
  post({ type: HELLO });
})();`;

export const PREVIEW_CAPABILITY_CLIENT_SOURCE =
  'import { observeClientCapabilityOutcomes } from "@facilis.dev/core/client";\n' +
  PREVIEW_CAPABILITY_CLIENT_BODY +
  "\n";
