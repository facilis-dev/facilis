// IDE-side dev-only egress bridge (D-229, issue #238).
//
// A generated project's server code sends an ordinary fetch to a declared backend. In the IDE
// preview that fetch runs in the WebContainer's browser, so a backend without CORS headers
// fails; this handler gives the project one same-origin hop instead. It is stateless and
// storage-free, and it logs only fixed actionable lines: no header value, body or query URL.
//
// The deployment's target list is the only reachable surface: a path segment names a target,
// that target's origin is the only host, and the remainder is concatenated. Nothing carrying
// authority or connection state crosses the hop: cookies, Host/Origin/Referer and hop-by-hop
// headers are dropped in both directions.

import { callerOrigin, originSet } from "../git-proxy/caller.mjs";

export { parseOrigins } from "../git-proxy/caller.mjs";

export const EGRESS_ROUTE_PREFIX = "/__facilis/dev/egress";

// Fixed because the line is for an operator, never the caller: it names the switch to flip.
const DISABLED_MESSAGE =
  "egress bridge is disabled in this deployment; enable network.egress to use it";

// Mirrors EGRESS_METHODS in @facilis.dev/core. This file runs unchanged in Workers, Node and
// the Vite dev server, so it cannot import the TypeScript package; the test checks the CORS
// advertisement against the core constant.
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const METHOD_SET = new Set(METHODS);

// Anything not named below (or an x- header, see shouldForwardHeader) is dropped: the upstream
// is a third party, and the tab's ambient credentials and identifying headers stop here.
const FORWARDED_REQUEST_HEADERS = new Set([
  "content-type",
  "accept",
  "accept-language",
  "authorization",
  "cache-control",
  "pragma",
  "range",
  "if-match",
  "if-none-match",
  "if-modified-since",
  "if-unmodified-since",
  "x-requested-with",
]);

// Mirrors FORBIDDEN_EGRESS_HEADERS in @facilis.dev/core (same reason as METHODS). Checked
// before the allowlist so a forbidden name can never slip through the x- prefix rule.
const FORBIDDEN_REQUEST_HEADERS = new Set([
  "cookie",
  "set-cookie",
  "host",
  "origin",
  "referer",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "proxy-authorization",
  "proxy-connection",
]);

// Hop-by-hop headers describe one connection. content-encoding and content-length go too:
// fetch may already have decoded the body, so copying them would make the browser decode or
// truncate it again. set-cookie never crosses: a backend's cookie is scoped to its own host.
const STRIPPED_RESPONSE_HEADERS = new Set([
  "set-cookie",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
]);

const NO_BODY_STATUS = new Set([204, 205, 304]); // Response throws if these carry a body.
const CORS_ALLOWED_HEADERS = [...FORWARDED_REQUEST_HEADERS].join(", ");
const CORS_EXPOSED_HEADERS = "content-type";

// The x- namespace is the convention for app-specific headers (x-api-key, x-request-id), so it
// is forwarded by default; x-forwarded-* is the exception because it tells a proxy about the
// client. The forbidden set is checked first so a prefix rule cannot forward it.
function shouldForwardHeader(name) {
  const lower = name.toLowerCase();
  if (FORBIDDEN_REQUEST_HEADERS.has(lower)) return false;
  if (FORWARDED_REQUEST_HEADERS.has(lower)) return true;
  return lower.startsWith("x-") && !lower.startsWith("x-forwarded-");
}

// The namespace is exactly prefix/<target-id>/<upstream-path>. The id is compared verbatim:
// no percent-decoding, no case folding, so two spellings cannot reach one target.
function parseRoute(url, prefix) {
  const head = `${prefix}/`;
  if (!url.pathname.startsWith(head)) return null;
  const rest = url.pathname.slice(head.length);
  if (rest === "") return null;
  const slash = rest.indexOf("/");
  const id = slash === -1 ? rest : rest.slice(0, slash);
  if (id === "") return null;
  // pathname cannot contain a query; keeping search separate makes the upstream URL one
  // concatenation of three already-bounded pieces.
  return { id, path: slash === -1 ? "/" : rest.slice(slash), search: url.search };
}
function baseHeaders() {
  return new Headers({ "cache-control": "no-store", "x-content-type-options": "nosniff" });
}

// CORS is echoed for the caller's own origin, never '*': only the page that sent the request
// may read the answer. A request without an Origin header (native tooling) needs no CORS.
function applyCors(headers, origin) {
  if (origin === null) return;
  headers.set("vary", "origin");
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-allow-methods", METHODS.join(", "));
  headers.set("access-control-allow-headers", CORS_ALLOWED_HEADERS);
  headers.set("access-control-expose-headers", CORS_EXPOSED_HEADERS);
}
function textResponse(status, message, origin = null) {
  const headers = baseHeaders();
  applyCors(headers, origin);
  headers.set("content-type", "text/plain");
  return new Response(message, { status, headers });
}

// A preflight advertises only names this bridge would forward, including an app-specific x-
// header the browser asks about. Forwarding rules stay the boundary; this only keeps the
// browser from blocking a request the bridge would allow.
function preflightResponse(origin, request) {
  const headers = baseHeaders();
  applyCors(headers, origin);
  const requested = request.headers.get("access-control-request-headers");
  if (requested !== null) {
    const allowed = requested
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name !== "" && shouldForwardHeader(name));
    if (allowed.length > 0) headers.set("access-control-allow-headers", allowed.join(", "));
  }
  return new Response(null, { status: 204, headers });
}

/**
 * Build the bridge.
 *
 * targets is the deployment's closed allowlist, enabled its master switch, allowedOrigins the
 * extra browser origins the operator names (the deployment's own host is always allowed), and
 * fetchImpl a seam for tests. log receives only the fixed, actionable lines below, coalesced
 * per reason/target id by the closure.
 *
 * @param {{
 *   targets?: readonly { id: string, origin: string }[],
 *   enabled?: boolean,
 *   allowedOrigins?: readonly string[],
 *   fetchImpl?: typeof fetch,
 *   log?: ((message: string) => void) | null,
 *   prefix?: string,
 * }} [options]
 * @returns {{ fetch: (request: Request) => Promise<Response> }}
 */
export function createEgressProxy({
  targets = [],
  enabled = false,
  allowedOrigins = [],
  fetchImpl = globalThis.fetch,
  log = null,
  prefix = EGRESS_ROUTE_PREFIX,
} = {}) {
  const permittedOrigins = originSet(allowedOrigins);
  const byId = new Map();
  for (const target of Array.isArray(targets) ? targets : []) {
    const id = typeof target?.id === "string" ? target.id : "";
    const origin = typeof target?.origin === "string" ? target.origin : "";
    if (id !== "" && origin !== "" && !byId.has(id)) byId.set(id, { id, origin });
  }

  // One line per reason/target id: a project retrying a disabled gate must not turn the dev
  // server output into a request log.
  const reported = new Set();
  const report =
    typeof log === "function"
      ? (key, message) => {
          if (reported.has(key)) return;
          reported.add(key);
          log(message);
        }
      : () => {};

  return {
    async fetch(request) {
      let url;
      try {
        url = new URL(request.url);
      } catch {
        return textResponse(400, "invalid request url");
      }

      // Caller bounding (D-208), reused from the git proxy: only this deployment's host or an
      // origin the operator named may call the bridge from a browser.
      const caller = callerOrigin(request.headers.get("origin"), url, permittedOrigins);
      if (!caller.allowed) {
        // No CORS headers on purpose: the browser must not read even this answer.
        return textResponse(403, "origin not allowed");
      }
      const origin = caller.origin;

      const route = parseRoute(url, prefix);
      if (route === null) return textResponse(404, "not found", origin);

      if (!enabled) {
        report("disabled", DISABLED_MESSAGE);
        return textResponse(404, "not found", origin);
      }

      const target = byId.get(route.id);
      if (target === undefined) {
        // The id is a path segment, never a query value; bound it so a crafted path cannot
        // write an unbounded line. Everything else in the message is fixed.
        const shown = route.id.length > 64 ? `${route.id.slice(0, 64)}...` : route.id;
        report(`target:${shown}`, `egress target "${shown}" is not declared in this deployment`);
        return textResponse(404, "not found", origin);
      }

      const method = request.method.toUpperCase();
      if (!METHOD_SET.has(method)) return textResponse(405, "method not allowed", origin);
      // Resolved before this answer: an unknown id is still a 404, so a successful preflight
      // never advertises a backend the deployment did not declare.
      if (method === "OPTIONS") return preflightResponse(origin, request);

      // Concatenation, never new URL(path, origin): a path starting with "//" would otherwise
      // be read as a replacement authority and reach an undeclared host.
      const upstreamUrl = `${target.origin}${route.path}${route.search}`;
      const headers = new Headers();
      request.headers.forEach((value, name) => {
        if (shouldForwardHeader(name)) headers.set(name, value);
      });

      let upstream;
      try {
        // Both bodies stay streams: a large upload or download must never be buffered here,
        // and this file calls no .text()/.arrayBuffer()/.json().
        upstream = await fetchImpl(upstreamUrl, {
          method,
          headers,
          body: request.body,
          duplex: "half",
          signal: request.signal,
          // Manual: a 3xx is a decision for this file, not something fetch may follow to a
          // host outside the declared origin.
          redirect: "manual",
        });
      } catch {
        // Opaque on purpose: an upstream error can carry a URL, a token in the query string or
        // an internal address, and none of it may reach the caller or the log.
        return textResponse(502, "egress bridge: upstream request failed", origin);
      }

      const headersOut = baseHeaders();
      for (const [name, value] of upstream.headers) {
        const lower = name.toLowerCase();
        if (STRIPPED_RESPONSE_HEADERS.has(lower)) continue;
        if (lower.startsWith("access-control-")) continue;
        headersOut.set(lower, value);
      }
      // Applied after the copy so an upstream CORS policy cannot widen what is echoed here.
      applyCors(headersOut, origin);

      if (upstream.status >= 300 && upstream.status < 400 && upstream.status !== 304) {
        const location = upstream.headers.get("location");
        let redirect = null;
        try {
          if (location !== null) redirect = new URL(location, upstreamUrl);
        } catch {
          redirect = null;
        }
        if (redirect === null || redirect.origin !== target.origin) {
          // A fixed line naming only the target: the refused host/path is never logged, and
          // the caller gets a readable 502 instead of an opaque CORS failure.
          report(
            `redirect:${target.id}`,
            `egress: redirect outside the declared origin refused for target ${target.id}`,
          );
          return textResponse(502, "egress bridge: upstream redirect refused", origin);
        }
        // Back through the bridge namespace, so the project's next request gets the same
        // checks instead of jumping straight to the target.
        headersOut.set("location", `${prefix}/${target.id}${redirect.pathname}${redirect.search}`);
      }

      const body = NO_BODY_STATUS.has(upstream.status) ? null : upstream.body;
      return new Response(body, { status: upstream.status, headers: headersOut });
    },
  };
}
