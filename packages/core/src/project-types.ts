/**
 * Shared project-contract types (SPEC §5.1, §7.2, §7.3, §9.2).
 *
 * The runtime manifest endpoint is retired (D-20261218-retire-the-manifest-endpoint); the
 * types still shared by core, Nitro, the AI validator and the release tooling live here so
 * those consumers keep one contract without a runtime manifest projection.
 */

export type {
  ColumnSnapshot,
  ForeignKeySnapshot,
  PolicySnapshot,
  SchemaSnapshot,
  TableSnapshot,
} from "@facilis.dev/db";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type BlockCategory = "data" | "form" | "layout" | "auth" | "feedback" | "media" | "other";

/** An API hint a block package used to declare (SPEC §7.2). */
export interface ApiHint {
  readonly method: HttpMethod;
  readonly path: string;
  readonly role: "reads" | "writes";
}

/** A registered block's manifest (SPEC §7.2); reserved — no block package ships (D-131). */
export interface BlockManifest {
  readonly name: string;
  readonly version: string;
  readonly category: BlockCategory;
  readonly description: string;
  /** JSON Schema of the block's props. */
  readonly propsSchema: Readonly<Record<string, unknown>>;
  readonly apiHints?: readonly ApiHint[];
  readonly i18nKeys?: readonly string[];
  readonly requiredPermissions?: readonly string[];
  readonly resourceBound?: boolean;
}

/**
 * SPEC §7.3 declares `summary`, while the framework AST pass naturally extracts a route
 * description; both are kept (additive) so neither producer has to drop information.
 */
export interface RouteMeta {
  readonly method: HttpMethod;
  readonly path: string;
  readonly operationId?: string;
  readonly summary?: string;
  readonly description?: string;
  /** Widened from SPEC §7.3's `string`: an authorized route may require several permissions. */
  readonly permission?: string | readonly string[];
  /** Declared callable from other origins (CORS); absent when the route is same-origin only. */
  readonly crossSite?: boolean;
  /** `rawSql: true` allows `db.execute` (D-157); absent when not declared or not readable. */
  readonly rawSql?: boolean;
  /** REQUIRED (SPEC §7.4): an empty array is an explicit "this route does not touch the DB". */
  readonly dbTables: readonly string[];
  /** `"table.column"` references used by the release diff and the entity explorer. */
  readonly dbColumns: readonly string[];
  readonly security: "required" | "optional" | "public" | "unknown";
  /** Source route file, for Studio jump-to. */
  readonly sourceFile?: string;
}

export type LocaleCatalogs = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** A non-fatal boot/runtime problem (D-119); every push also reaches the operator log. */
export interface RuntimeWarning {
  /** Machine-readable code; no prose for clients. */
  readonly code: string;
  readonly message: string;
  readonly section?: string;
  readonly sourceFile?: string;
}
