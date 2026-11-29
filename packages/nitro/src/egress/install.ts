import { parseEgressOrigin, type FacilisEgressTarget } from "@facilis.dev/core";

import { egressRequestHeaders, matchEgressTarget, rewriteEgressRequest } from "./route.ts";

/**
 * Set on the patched function so a second install recognizes its own work, and greppable in a
 * built artifact so production-absence.test.ts can prove a production build carries no patch.
 */
export const EGRESS_BRIDGE_MARKER = "__facilisEgressBridge";

export interface InstallEgressBridgeOptions {
  readonly targets: readonly FacilisEgressTarget[];
  readonly ideOrigin: string;
  /** Test seam: called instead of the global fetch, which uninstall still restores. */
  readonly fetchImpl?: typeof globalThis.fetch;
  /** Receives fixed, value-free diagnostics; never a header or a body. */
  readonly warn?: (message: string) => void;
}

type MarkedFetch = typeof globalThis.fetch & { [EGRESS_BRIDGE_MARKER]?: boolean };

/** Returned for every install that must be a no-op, so callers can uninstall blindly. */
const NOOP_UNINSTALL = (): void => {};

const INVALID_ORIGIN_MESSAGE =
  "[facilis] FACILIS_IDE_ORIGIN is not a valid http(s) origin; server calls go direct (not through the IDE bridge)";

/**
 * Installs the dev-only outbound-fetch patch and returns an uninstall function (D-229).
 *
 * The patch exists only inside the project's dev server: with no IDE origin, no declared
 * targets or an invalid origin nothing is patched, so a plain `pnpm dev` keeps Node's fetch
 * and behaves exactly like the deployed server. Every call the allowlist does not match is
 * forwarded with the original input and init object, so deployed parity is testable by
 * identity, not by rewriting a request and rewriting it back.
 */
export function installEgressBridge({
  targets,
  ideOrigin,
  fetchImpl,
  warn,
}: InstallEgressBridgeOptions): () => void {
  if (targets.length === 0) return NOOP_UNINSTALL;
  // The manifest env value may carry a trailing slash; the parser rejects anything else that
  // is not a bare origin (a path, a wildcard, userinfo) because the bridge path is appended.
  const origin = parseEgressOrigin(ideOrigin.replace(/\/+$/, ""));
  if (origin === null) {
    warn?.(INVALID_ORIGIN_MESSAGE);
    return NOOP_UNINSTALL;
  }
  if (isBridge(globalThis.fetch)) return NOOP_UNINSTALL;

  const original = fetchImpl ?? globalThis.fetch;
  const bridge: MarkedFetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = absoluteUrl(input);
      // Relative URLs (and strings a URL parser rejects) are not integrations: they resolve
      // against whatever base the caller expects and must not be reinterpreted here.
      if (url === null) return original(input, init);

      const target = matchEgressTarget(targets, url);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      const rewrite =
        target === null ? null : rewriteEgressRequest({ targets, ideOrigin: origin, url, method });
      // Undeclared origin or undeclared method: the exact same input/init reach the original
      // fetch, including a Request object with its own body and signal.
      if (target === null || rewrite === null) return original(input, init);

      const source =
        init?.headers !== undefined
          ? new Headers(init.headers)
          : input instanceof Request
            ? input.headers
            : undefined;
      const headers = egressRequestHeaders(target, source);
      // The body is forwarded by reference, never read or buffered here: reading it would
      // consume the caller's stream before the original fetch could send it.
      const body = init?.body ?? (input instanceof Request ? input.body : undefined);
      const rewritten: RequestInit = {
        method,
        headers,
        signal: init?.signal ?? (input instanceof Request ? input.signal : undefined),
      };
      if (body !== undefined && body !== null) {
        // fetch accepts a ReadableStream body, but undici-types' BodyInit does not list it;
        // a stream also needs duplex:"half" or Node rejects the request outright.
        rewritten.body = body as RequestInit["body"];
        rewritten.duplex = "half";
      }
      // No try/catch: a rejected original fetch is the caller's error and must keep its type.
      return original(rewrite.url, rewritten);
    },
    { [EGRESS_BRIDGE_MARKER]: true },
  );

  globalThis.fetch = bridge;
  return () => {
    // Only remove what this install put there: another patch (or a test stub) installed later
    // owns the global now, and restoring over it would silently break it.
    if (globalThis.fetch !== bridge) return;
    globalThis.fetch = original;
  };
}

function isBridge(fetchImpl: typeof globalThis.fetch): boolean {
  return (fetchImpl as MarkedFetch)[EGRESS_BRIDGE_MARKER] === true;
}

/** Absolute URL for the three fetch input shapes; `null` when the string is relative. */
function absoluteUrl(input: string | URL | Request): URL | null {
  try {
    if (typeof input === "string") return new URL(input);
    if (input instanceof URL) return input;
    return new URL(input.url);
  } catch {
    return null;
  }
}
