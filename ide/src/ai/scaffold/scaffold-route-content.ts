// The route SKELETON the scaffold writes (issue #264), one template per HTTP method.
//
// This is the template half of the tool: the handler in scaffold-tool.ts holds no source text,
// so a change in the route conventions is a change here, and the tests that run the real
// validator over the output fail when the skeleton stops matching the framework.

import type { TableFact } from "@facilis.dev/ai";

import { paramZod, payloadFields, primaryKeyOf, type BodyField } from "./scaffold-fields";
import {
  refused,
  type RouteTarget,
  type ScaffoldAttempt,
  type ScaffoldMethod,
} from "./scaffold-types";

export interface RouteSkeleton {
  readonly method: ScaffoldMethod;
  readonly target: RouteTarget;
  readonly table: TableFact;
  readonly permission: readonly string[];
  readonly description: string;
}

const CORE = 'import { defineAuthorizedHandler } from "@facilis.dev/core";';
const CORE_FAIL = 'import { defineAuthorizedHandler, fail } from "@facilis.dev/core";';
const EQUALS = 'import { eq } from "@facilis.dev/db/pg-core";';
const ZOD = 'import { z } from "@facilis.dev/core/zod";';

/** The `params` schema: the record's own key is typed from the schema, a parent key is a string. */
function paramLine(params: readonly string[], zod: string): string[] {
  return ["    params: z.object({ " + params.map((name) => name + ": " + zod).join(", ") + " }),"];
}

function bodyLines(fields: readonly BodyField[], allOptional: boolean): string[] {
  return [
    "    body: z.object({",
    ...fields.map(
      (field) =>
        "      " +
        field.property +
        ": " +
        field.zod +
        (allOptional || !field.required ? ".optional()" : "") +
        ",",
    ),
    "    }),",
  ];
}

/** The Drizzle value for one body field; a timestamp converts an ISO string into a Date. */
function valueOf(field: BodyField): string {
  const parsed = "body." + field.property;
  const converted = field.convert(parsed);
  return converted === parsed ? parsed : parsed + " === undefined ? undefined : " + converted;
}

function entryLines(fields: readonly BodyField[], server: readonly string[]): string[] {
  return [
    ...fields.map((field) => "        " + field.property + ": " + valueOf(field) + ","),
    ...server.map((entry) => "        " + entry + ","),
  ];
}

function configLines(skeleton: RouteSkeleton, extra: readonly string[]): string[] {
  return [
    "  {",
    "    permission: [" + skeleton.permission.map((value) => '"' + value + '"').join(", ") + "],",
    ...extra,
    '    dbTables: ["' + skeleton.table.name + '"],',
    '    description: "' + skeleton.description + '",',
    "  },",
  ];
}

const NOT_FOUND = '    if (row === undefined) return fail("not_found");';

/** The one query a method performs, as complete handler lines. */
function handlerLines(
  skeleton: RouteSkeleton,
  binding: string,
): { ok: true; lines: string[] } | { ok: false; reason: string } {
  const { method, target, table } = skeleton;
  const item = !target.collection;
  const key = primaryKeyOf(table);
  const param = target.params[0] ?? "id";
  const payload = payloadFields(table);
  if (payload.blocked.length > 0) {
    return {
      ok: false,
      reason:
        "column(s) " +
        payload.blocked.join(", ") +
        " of " +
        table.name +
        " are required but their type has no Zod mapping; write this route by hand.",
    };
  }
  if (method === "GET" && !item) {
    return { ok: true, lines: ["  async (_event, { db }) => db.select().from(" + binding + "),"] };
  }
  if (key === null) {
    return {
      ok: false,
      reason: table.name + " needs a single-column primary key; write this route by hand.",
    };
  }
  const ownKey = binding + "." + key.property;
  if (method === "GET") {
    return {
      ok: true,
      lines: [
        "  async (_event, { params, db }) => {",
        "    const [row] = await db.select().from(" +
          binding +
          ").where(eq(" +
          ownKey +
          ", params." +
          param +
          "));",
        "",
        NOT_FOUND,
        "    return row;",
        "  },",
      ],
    };
  }
  if (method === "POST") {
    if (payload.fields.length === 0 && payload.server.length === 0) {
      return {
        ok: false,
        reason: table.name + " has no settable column; write this route by hand.",
      };
    }
    const destructure = payload.server.length > 0 ? "{ body, auth, db }" : "{ body, db }";
    return {
      ok: true,
      lines: [
        "  async (_event, " + destructure + ") => {",
        "    const [row] = await db",
        "      .insert(" + binding + ")",
        "      .values({",
        ...entryLines(
          payload.fields,
          payload.server.map((entry) => entry.property + ": " + entry.expression),
        ),
        "      })",
        "      .returning();",
        "",
        '    if (row === undefined) return fail("internal_error");',
        "    return row;",
        "  },",
      ],
    };
  }
  if (method === "PATCH") {
    if (payload.fields.length === 0) {
      return {
        ok: false,
        reason: table.name + " has no settable column; write this route by hand.",
      };
    }
    return {
      ok: true,
      lines: [
        "  async (_event, { params, body, db }) => {",
        "    const [row] = await db",
        "      .update(" + binding + ")",
        "      .set({",
        ...entryLines(payload.fields, []),
        "      })",
        "      .where(eq(" + ownKey + ", params." + param + "))",
        "      .returning();",
        "",
        NOT_FOUND,
        "    return row;",
        "  },",
      ],
    };
  }
  return {
    ok: true,
    lines: [
      "  async (_event, { params, db }) => {",
      "    const [row] = await db",
      "      .delete(" + binding + ")",
      "      .where(eq(" + ownKey + ", params." + param + "))",
      "      .returning({ " + key.property + ": " + ownKey + " });",
      "",
      NOT_FOUND,
      "    return row;",
      "  },",
    ],
  };
}

/** The skeleton route file for one method; a refusal means the facts cannot express it. */
export function renderRoute(skeleton: RouteSkeleton): ScaffoldAttempt<string> {
  const binding = skeleton.table.binding;
  if (binding === null) {
    return refused(
      "missing-schema",
      'table "' + skeleton.table.name + '" is not declared as a const binding in db/.',
    );
  }
  const key = primaryKeyOf(skeleton.table);
  const item = !skeleton.target.collection;
  const payload = payloadFields(skeleton.table);
  const handler = handlerLines(skeleton, binding);
  if (!handler.ok) return refused("untyped-column", handler.reason);
  const zodKey = key === null ? null : paramZod(key);
  if (item && zodKey === null) {
    return refused(
      "untyped-column",
      "primary key " + skeleton.table.name + "." + (key?.property ?? "") + " has no Zod mapping.",
    );
  }
  const needsBody = !skeleton.target.collection
    ? skeleton.method === "PATCH"
    : skeleton.method === "POST";
  const extra: string[] = [];
  if (skeleton.target.params.length > 0) {
    extra.push(
      ...paramLine(skeleton.target.params, item ? (zodKey ?? "z.string()") : "z.string().min(1)"),
    );
  }
  if (needsBody) extra.push(...bodyLines(payload.fields, skeleton.method === "PATCH"));
  // Only the imports this skeleton uses: the project compiles with noUnusedLocals, so an
  // unused import would turn the scaffold into a typecheck failure.
  const usesZod = needsBody || skeleton.target.params.length > 0;
  const usesEquals = item;
  const usesFail = !(skeleton.method === "GET" && !item);
  const imports = [
    usesZod ? ZOD : undefined,
    usesEquals ? EQUALS : undefined,
    usesFail ? CORE_FAIL : CORE,
    "import { " + binding + ' } from "~/db/schema";',
  ].filter((line): line is string => line !== undefined);
  const lines = [
    ...imports,
    "",
    "export default defineAuthorizedHandler(",
    ...configLines(skeleton, extra),
    ...handler.lines,
    ");",
    "",
  ];
  return { ok: true, value: lines.join("\n") };
}
