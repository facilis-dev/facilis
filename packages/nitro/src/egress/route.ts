import {
  DEFAULT_EGRESS_CONFIG,
  EGRESS_BRIDGE_PREFIX,
  FORBIDDEN_EGRESS_HEADERS,
  facilisEgressConfigSchema,
  type FacilisEgressConfig,
  type FacilisEgressTarget,
} from "@facilis.dev/core";

/**
 * Pure rewrite logic for the dev-only egress bridge (D-229).
 *
 * Nothing here touches Node or the network: the plugin and the fetch patch supply the URL and
 * the headers, so the allowlist can be tested without booting a dev server.
 */

/**
 * Parses the project's `egress` section, degrading to "disabled" instead of throwing.
 *
 * The section is authored by the project and read at boot: a malformed value must not stop the
 * dev server, and the safe default is the one that bridges nothing.
 */
export function readEgressConfig(value: unknown): FacilisEgressConfig {
  const parsed = facilisEgressConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_EGRESS_CONFIG;
}

/**
 * Finds the declared target for a URL, or `null`.
 *
 * The comparison is exact (`url.origin === target.origin`): an allowlist that matched by
 * prefix would let `https://api.example.com.evil` inherit a target's authority.
 */
export function matchEgressTarget(
  targets: readonly FacilisEgressTarget[],
  url: URL,
): FacilisEgressTarget | null {
  for (const target of targets) {
    if (target.origin === url.origin) return target;
  }
  return null;
}

/**
 * True when the target opted into this method. HTTP methods are case-sensitive in the spec but
 * case-insensitive in practice, so both sides are compared upper-case.
 */
export function isEgressMethodAllowed(target: FacilisEgressTarget, method: string): boolean {
  const normalized = method.toUpperCase();
  return target.methods.some((allowed) => allowed === normalized);
}

/**
 * Copies only the headers the target declared, never a forbidden one.
 *
 * The schema already rejects forbidden names in a target's list, but this filter runs at
 * request time and must not trust an object that was not parsed (a hand-built config or a
 * future caller): a cookie or a Host/Origin/Referer still cannot cross the bridge.
 */
export function egressRequestHeaders(
  target: FacilisEgressTarget,
  source: Headers | undefined,
): Headers {
  const headers = new Headers();
  if (source === undefined) return headers;
  const allowed = new Set(target.headers.map((name) => name.toLowerCase()));
  source.forEach((value, name) => {
    const lower = name.toLowerCase();
    if (!allowed.has(lower) || FORBIDDEN_EGRESS_HEADERS.has(lower)) return;
    headers.set(lower, value);
  });
  return headers;
}

/**
 * Builds the bridge URL by concatenation, never `new URL(path, origin)`.
 *
 * The upstream URL's path comes from the caller. If it starts with `//`, the URL constructor
 * would read it as an authority and the request would leave for another host; concatenating
 * keeps it a path under the IDE origin.
 */
export function buildEgressUrl(target: FacilisEgressTarget, ideOrigin: string, url: URL): string {
  return `${ideOrigin}${EGRESS_BRIDGE_PREFIX}/${target.id}${url.pathname}${url.search}`;
}

export interface EgressRewrite {
  /** Absolute URL on the IDE origin, under the bridge prefix. */
  readonly url: string;
  /** The declared target that owns the original origin. */
  readonly targetId: string;
}

export interface EgressRewriteRequest {
  readonly targets: readonly FacilisEgressTarget[];
  readonly ideOrigin: string;
  readonly url: URL;
  readonly method: string;
}

/**
 * Decides whether a request is bridged and where it goes.
 *
 * `null` means "leave it alone", which is the deployed behaviour: a relative or non-http(s)
 * URL is not a server-side integration, an undeclared origin is not in the allowlist, and a
 * method the target did not declare must not be forwarded.
 */
export function rewriteEgressRequest({
  targets,
  ideOrigin,
  url,
  method,
}: EgressRewriteRequest): EgressRewrite | null {
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const target = matchEgressTarget(targets, url);
  if (target === null) return null;
  if (!isEgressMethodAllowed(target, method)) return null;
  return { url: buildEgressUrl(target, ideOrigin, url), targetId: target.id };
}
