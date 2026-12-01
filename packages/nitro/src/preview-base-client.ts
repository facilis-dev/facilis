// The dev-only preview base-path client (D-237, issue #239), injected into a generated
// project's index.html by the Facilis Vite plugin in serve mode ONLY. It makes a root-relative
// call site that writes the production path work in the IDE preview, where the app is served
// under /preview/<port>/: fetch, XHR and EventSource URLs are prefixed with the base instead.
//
// Plain JS in a string on purpose: it runs as a classic inline script in the preview document,
// before the app's module scripts, with no imports to resolve. Kept dependency-free and
// idempotent so an HMR re-injection never double-wraps. It mirrors the pure rule in
// preview-base-path.ts; the parity table in the test keeps the two honest.

import { PREVIEW_BASE_PATH_PATTERN, PREVIEW_DEV_INTERNAL_PREFIXES } from "./preview-base-path.ts";

/** Grep marker for the production-artifact check: this string must never appear in a build. */
export const PREVIEW_BASE_MARKER = "__facilisPreviewBase";

export const PREVIEW_BASE_CLIENT_SOURCE = String.raw`(() => {
  "use strict";
  var PREVIEW_BASE = new RegExp(${JSON.stringify(PREVIEW_BASE_PATH_PATTERN)});
  var DEV_INTERNAL = ${JSON.stringify(PREVIEW_DEV_INTERNAL_PREFIXES)};
  if (window.__facilisPreviewBase) return;
  var state = { base: "", rewrites: 0 };
  window.__facilisPreviewBase = state;

  function pathnameOf(url) {
    var end = url.search(/[?#]/);
    return end === -1 ? url : url.slice(0, end);
  }

  function basePath(pathname) {
    var match = PREVIEW_BASE.exec(String(pathname || ""));
    return match ? match[0] : "";
  }

  function isDevInternal(pathname) {
    for (var i = 0; i < DEV_INTERNAL.length; i++) {
      if (pathname === DEV_INTERNAL[i].slice(0, -1) || pathname.indexOf(DEV_INTERNAL[i]) === 0) return true;
    }
    return false;
  }

  // Mirror of rewritePreviewUrl: null means "leave the call exactly as written".
  function rewrite(url) {
    if (state.base === "") return null;
    if (url.charAt(0) !== "/" || url.charAt(1) === "/" || url.charAt(1) === "\\") return null;
    var pathname = pathnameOf(url);
    if (basePath(pathname) !== "") return null;
    if (isDevInternal(pathname)) return null;
    state.rewrites += 1;
    return state.base + url;
  }

  function rewriteParts(pathname, search, hash) {
    return rewrite(pathname + (search || "") + (hash || ""));
  }

  // Returns the replacement input, or null when the call must pass through untouched.
  function rewriteFetchInput(input) {
    if (typeof input === "string") return rewrite(input);
    if (typeof URL !== "undefined" && input instanceof URL) {
      if (input.origin !== location.origin) return null;
      var fromUrl = rewriteParts(input.pathname, input.search, input.hash);
      return fromUrl === null ? null : new URL(fromUrl, location.origin).href;
    }
    if (typeof Request !== "undefined" && input instanceof Request) {
      var parsed;
      try { parsed = new URL(input.url); } catch (error) { return null; }
      if (parsed.origin !== location.origin) return null;
      var rewritten = rewriteParts(parsed.pathname, parsed.search, "");
      if (rewritten === null) return null;
      // new Request(url, request) copies method, headers, body, signal and credentials; a
      // request whose body is already used throws, and the original input goes through.
      try { return new Request(new URL(rewritten, location.origin).href, input); } catch (error) { return null; }
    }
    return null;
  }

  var origFetch = null;
  function wrapFetch() {
    if (origFetch || typeof window.fetch !== "function") return;
    origFetch = window.fetch;
    // The original promise is returned untouched (streaming bodies, aborts and credentials
    // pass through): the same transparency contract as the D-200 metrics wrapper, which wraps
    // THIS function when the IDE enables it, so it still records app-relative routes.
    window.fetch = function (input, init) {
      var next = null;
      try { next = rewriteFetchInput(input); } catch (error) { next = null; }
      if (next !== null) return origFetch.call(this, next, init);
      return origFetch.apply(this, arguments);
    };
  }

  function rewriteXhrUrl(url) {
    if (typeof url === "string") {
      var next = rewrite(url);
      return next === null ? url : next;
    }
    if (typeof URL !== "undefined" && url instanceof URL) {
      if (url.origin !== location.origin) return url;
      var rewritten = rewriteParts(url.pathname, url.search, url.hash);
      return rewritten === null ? url : location.origin + rewritten;
    }
    return url;
  }

  var origOpen = null;
  function wrapXhr() {
    var proto = window.XMLHttpRequest ? window.XMLHttpRequest.prototype : null;
    if (proto === null || origOpen || typeof proto.open !== "function") return;
    origOpen = proto.open;
    proto.open = function (method, url) {
      var next = rewriteXhrUrl(url);
      if (next === url) return origOpen.apply(this, arguments);
      var args = Array.prototype.slice.call(arguments);
      args[1] = next;
      return origOpen.apply(this, args);
    };
  }

  function wrapEventSource() {
    var Orig = window.EventSource;
    if (typeof Orig !== "function" || Orig.__facilisPreviewBaseWrapped) return;
    function FacilisPreviewEventSource(url, config) {
      return new Orig(rewriteXhrUrl(url), config);
    }
    FacilisPreviewEventSource.prototype = Orig.prototype;
    try { Object.setPrototypeOf(FacilisPreviewEventSource, Orig); } catch (error) { /* statics stay on the original */ }
    FacilisPreviewEventSource.__facilisPreviewBaseWrapped = true;
    window.EventSource = FacilisPreviewEventSource;
  }

  state.base = basePath(location.pathname);
  if (state.base === "") return;
  wrapFetch();
  wrapXhr();
  wrapEventSource();
})();
`;
