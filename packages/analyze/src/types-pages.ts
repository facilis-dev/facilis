// Page/client-consumer fact shapes, split from types.ts so the base fact model stays under
// the 300-line source limit. Re-exported by types.ts, so `from "./types.ts"` keeps working.

import type { HttpMethod, SourceRef, UnknownFact } from "./types.ts";

export type PageKind = "page" | "component" | "lib" | "other";

export type PathKind = "literal" | "concat" | "template" | "builder" | "dynamic" | "unknown";

export interface RouteCallFact {
  readonly expression: string;
  readonly kind: PathKind;
  readonly staticPrefix: string | null;
  readonly matchedRouteIds: readonly string[];
  readonly source: SourceRef;
  readonly unknown: readonly UnknownFact[];
}

/**
 * A call to an origin other than the page's own (#251): recorded as a fact, never a
 * diagnostic, so a page's dependency on an outside origin is visible where the page is read.
 */
export interface ExternalCallFact {
  /** Canonical origin: `https://host[:port]`, or `//host` for a protocol-relative call. */
  readonly origin: string;
  readonly method: HttpMethod;
  /** Source text of the URL argument, for the inspector. */
  readonly expression: string;
  readonly source: SourceRef;
}

export interface PageFact {
  readonly path: string;
  readonly kind: PageKind;
  readonly calls: readonly RouteCallFact[];
  /** Calls that leave the page's origin, in source order. */
  readonly externalCalls: readonly ExternalCallFact[];
  readonly source: SourceRef;
  readonly unknown: readonly UnknownFact[];
}
