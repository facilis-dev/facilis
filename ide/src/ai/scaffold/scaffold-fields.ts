// Schema facts → the request fields a scaffolded route can build (issue #264).
//
// The scaffold never guesses a column type: a type it cannot map is left out of the request
// body when the column is optional, and REFUSES the whole scaffold when the route could not
// construct a valid insert without it. Emitting a body field the compiler cannot accept would
// recreate exactly the repair round this tool removes, so silence is not an option here.

import type { ColumnFact, TableFact } from "@facilis.dev/ai";

/** One request-body field, derived from one Drizzle column. */
export interface BodyField {
  /** Drizzle property key: the object key in the body and in `.values()/.set()`. */
  readonly property: string;
  /** The Zod expression for the field, without the trailing `.optional()`. */
  readonly zod: string;
  /** Required in the body: the column is NOT NULL and has no default to fall back on. */
  readonly required: boolean;
  /** Wrap the parsed value before it reaches Drizzle (a timestamp arrives as an ISO string). */
  readonly convert: (expression: string) => string;
}

/** A column the route fills itself rather than accepting from the client. */
export interface ServerField {
  /** Drizzle property key. */
  readonly property: string;
  /** The expression the insert uses, e.g. `auth.userId`. */
  readonly expression: string;
}

export interface PayloadFields {
  readonly fields: readonly BodyField[];
  /** Server-filled columns the insert must set (the owner of the row). */
  readonly server: readonly ServerField[];
  /** Required columns whose type has no Zod mapping: the scaffold cannot build them. */
  readonly blocked: readonly string[];
}

const IDENTITY = (expression: string): string => expression;

/** Timestamps arrive as ISO strings and Drizzle expects a Date in its default mode. */
const AS_DATE = (expression: string): string => "new Date(" + expression + ")";

const ZOD_BY_TYPE: Readonly<Record<string, { zod: string; convert: (value: string) => string }>> = {
  text: { zod: "z.string()", convert: IDENTITY },
  varchar: { zod: "z.string()", convert: IDENTITY },
  char: { zod: "z.string()", convert: IDENTITY },
  uuid: { zod: "z.uuid()", convert: IDENTITY },
  boolean: { zod: "z.boolean()", convert: IDENTITY },
  smallint: { zod: "z.number().int()", convert: IDENTITY },
  integer: { zod: "z.number().int()", convert: IDENTITY },
  real: { zod: "z.number()", convert: IDENTITY },
  numeric: { zod: "z.number()", convert: IDENTITY },
  "double precision": { zod: "z.number()", convert: IDENTITY },
  json: { zod: "z.unknown()", convert: IDENTITY },
  jsonb: { zod: "z.unknown()", convert: IDENTITY },
  date: { zod: "z.iso.date()", convert: IDENTITY },
  time: { zod: "z.string()", convert: IDENTITY },
  timestamp: { zod: "z.iso.datetime()", convert: AS_DATE },
  "timestamp with time zone": { zod: "z.iso.datetime()", convert: AS_DATE },
};

/** System-managed columns the framework fills; never a client-supplied body field. */
const SYSTEM_COLUMNS = new Set(["createdAt", "updatedAt"]);

/** `varchar(200)` and `timestamp(3) with time zone` map by their builder name. */
function baseType(display: string): string {
  return display
    .replace(/\(.*?\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The Zod mapping for a column type, or null when the scaffold cannot type it. */
export function zodForType(type: string): BodyField["zod"] | null {
  return ZOD_BY_TYPE[baseType(type)]?.zod ?? null;
}

/** The conversion for a column type; identity when the parsed value is already the column's. */
function convertForType(type: string): (value: string) => string {
  return ZOD_BY_TYPE[baseType(type)]?.convert ?? IDENTITY;
}

/** The column that holds the row's scope (`ownerId`/`tenantId`), from facts, then names. */
function scopeKind(table: TableFact, column: ColumnFact): "tenant" | "owner" | null {
  if (table.scope !== null && table.scope.column === column.property) return table.scope.kind;
  if (column.property === "tenantId") return "tenant";
  if (column.property === "ownerId") return "owner";
  return null;
}

/** The single-column primary key, or null for a composite one. */
export function primaryKeyOf(table: TableFact): ColumnFact | null {
  if (table.primaryKey.length !== 1) return null;
  const property = table.primaryKey[0];
  return table.columns.find((column) => column.property === property) ?? null;
}

/**
 * The fields a body schema can offer: every column the client may set, the server-filled owner,
 * and the required columns the type mapper could not express (a refusal, not a silent drop).
 */
export function payloadFields(table: TableFact): PayloadFields {
  const fields: BodyField[] = [];
  const server: ServerField[] = [];
  const blocked: string[] = [];
  for (const column of table.columns) {
    if (column.primaryKey) continue;
    const scope = scopeKind(table, column);
    if (scope === "tenant") continue;
    if (scope === "owner") {
      // The row's owner is the authenticated user, never a client-supplied value.
      server.push({ property: column.property, expression: "auth.userId" });
      continue;
    }
    if (SYSTEM_COLUMNS.has(column.property)) continue;
    const zod = zodForType(column.type);
    if (zod === null) {
      if (column.notNull && column.default === null) blocked.push(column.property);
      continue;
    }
    fields.push({
      property: column.property,
      zod,
      required: column.notNull && column.default === null,
      convert: convertForType(column.type),
    });
  }
  return { fields, server, blocked };
}

/** The Zod expression for a primary-key route parameter (the `params` schema). */
export function paramZod(column: ColumnFact): string | null {
  if (baseType(column.type) === "integer" || baseType(column.type) === "smallint") {
    return "z.coerce.number().int()";
  }
  return zodForType(column.type);
}
