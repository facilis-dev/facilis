// The scaffold tool's shared shapes (issue #264).
//
// A scaffold REFUSES with data, like a refused write: the model reads the reason and the facts
// behind it, then repairs its call or writes the file by hand. Only a malformed argument throws.

/** The HTTP methods a scaffolded route can express. */
export type ScaffoldMethod = "GET" | "POST" | "PATCH" | "DELETE";

export const SCAFFOLD_METHODS: readonly ScaffoldMethod[] = ["GET", "POST", "PATCH", "DELETE"];

/** One route the Nitro file router can express, derived from the URL and the method. */
export interface RouteTarget {
  /** Project-relative file the router derives from the URL (SPEC §4.2). */
  readonly filePath: string;
  /** Normalized URL path, parameters written as `:name`. */
  readonly routePath: string;
  /** URL parameter names in path order. */
  readonly params: readonly string[];
  /** True when the last segment is a resource, not a parameter. */
  readonly collection: boolean;
}

/** Why a scaffold refused; the code is what the model branches on, the message is the detail. */
export type ScaffoldRefusalCode =
  | "invalid-path"
  | "reserved-path"
  | "unsupported-method"
  | "unknown-table"
  | "unknown-permission"
  | "missing-schema"
  | "composite-key"
  | "untyped-column"
  | "no-payload"
  | "file-exists"
  | "invalid-catalogue"
  | "no-route-table"
  | "already-routed"
  | "no-project"
  | "no-writes";

export interface ScaffoldRefusal {
  readonly ok: false;
  readonly refused: ScaffoldRefusalCode;
  /** One English sentence the model can act on, naming the facts it has to change. */
  readonly message: string;
}

export type ScaffoldAttempt<T> = { readonly ok: true; readonly value: T } | ScaffoldRefusal;

export function refused(code: ScaffoldRefusalCode, message: string): ScaffoldRefusal {
  return { ok: false, refused: code, message };
}
