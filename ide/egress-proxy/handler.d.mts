// Types for the dev-only egress bridge handler (D-229). The implementation is .mjs so the
// same file can run in Workers, Node and Vite's dev server; this declaration is what the
// TypeScript Vite plugin sees.

export declare const EGRESS_ROUTE_PREFIX: string;

/** Re-exported from ../git-proxy/caller.mjs: a deployment's EGRESS_ALLOWED_ORIGINS. */
export declare function parseOrigins(value?: string | null): string[];

export type EgressProxyFetch = (request: Request) => Promise<Response>;

/** One declared backend: the id names it in the bridge path, the origin is its only host. */
export interface EgressTarget {
  id: string;
  origin: string;
}

export interface EgressProxyOptions {
  /** The deployment's closed allowlist; an id not in it is a 404, never a passthrough. */
  targets?: readonly EgressTarget[];
  /** The deployment gate; false makes the whole namespace answer 404. */
  enabled?: boolean;
  /** Extra browser origins; the deployment's own host is always allowed. */
  allowedOrigins?: readonly string[];
  fetchImpl?: typeof fetch;
  /**
   * Receives only the fixed, actionable lines the handler defines, at most one per
   * reason/target id. Never a header value, a body or a URL with a query.
   */
  log?: ((message: string) => void) | null;
  prefix?: string;
}

export interface EgressProxy {
  fetch: EgressProxyFetch;
}

export declare function createEgressProxy(options?: EgressProxyOptions): EgressProxy;
