// The scaffold tool (issue #264): the PTC face of ide/src/ai/scaffold.
//
// The handler only parses arguments and serialises the outcome; every fact decision (which
// table, which segments, which primitives) lives in the scaffold modules, and every write goes
// through ChatWrites exactly like write_file.

import type { Analysis } from "@facilis.dev/ai";

import type { ChatWrites } from "../chat-writes";
import type { PatchValidationHost } from "../patch-validation";
import { scaffoldPage, scaffoldRoute, type ScaffoldResult } from "../scaffold/scaffold";
import { SCAFFOLD_METHODS, type ScaffoldMethod } from "../scaffold/scaffold-types";
import type { RuntimeToolHandler } from "./graph-tools";
import { PtcToolError, type PtcJson } from "./protocol";

export interface ScaffoldToolHost {
  readonly writes?: ChatWrites;
}

type Args = Record<string, unknown>;

const MAX_PATH_CHARS = 500;
const MAX_TITLE_CHARS = 120;
const MAX_PERMISSION_CHARS = 120;

function refuse(message: string): never {
  throw new PtcToolError("capability", message);
}

function argsOf(value: unknown): Args {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    refuse(
      'arguments must be one JSON object, e.g. tools.scaffold({ kind: "route", method: "GET", path: "/api/todos", table: "todos", permission: ["todos:read"] })',
    );
  }
  return value as Args;
}

function text(args: Args, key: string, max: number): string {
  const value = args[key];
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    refuse(key + " must be a non-empty string of at most " + max + " characters");
  }
  return value.trim();
}

function method(args: Args): ScaffoldMethod {
  const value = text(args, "method", 10).toUpperCase();
  const found = SCAFFOLD_METHODS.find((entry) => entry === value);
  if (found === undefined) refuse("method must be one of " + SCAFFOLD_METHODS.join(", "));
  return found;
}

/** A route's permission: one string or an array, each declared in facilis.config.ts. */
function permission(args: Args): readonly string[] {
  const value = args["permission"];
  if (value === undefined) {
    refuse(
      "permission is required: a string or an array of strings (use [] only for a public route)",
    );
  }
  const values = Array.isArray(value) ? value : [value];
  for (const entry of values) {
    if (
      typeof entry !== "string" ||
      entry.trim().length === 0 ||
      entry.length > MAX_PERMISSION_CHARS
    ) {
      refuse(
        "every permission must be a non-empty string of at most " +
          MAX_PERMISSION_CHARS +
          " characters",
      );
    }
  }
  return (values as string[]).map((entry) => entry.trim());
}

function json(result: ScaffoldResult): PtcJson {
  return JSON.parse(JSON.stringify(result)) as PtcJson;
}

export function createScaffoldToolHandlers(
  host: PatchValidationHost & ScaffoldToolHost,
  analysis: () => Promise<Analysis>,
): Readonly<Record<string, RuntimeToolHandler>> {
  const writes = host.writes;
  if (writes === undefined) return {};
  const deps = { host: { ...host, writes }, analysis };
  return {
    async scaffold(rawArgs, options) {
      const args = argsOf(rawArgs);
      const kind = text(args, "kind", 16);
      const signal = options?.signal;
      if (kind === "route") {
        return json(
          await scaffoldRoute(
            { ...deps, signal },
            {
              method: method(args),
              path: text(args, "path", MAX_PATH_CHARS),
              table: text(args, "table", MAX_PATH_CHARS),
              permission: permission(args),
            },
          ),
        );
      }
      if (kind === "page") {
        const title = args["title"];
        if (title !== undefined && (typeof title !== "string" || title.length > MAX_TITLE_CHARS)) {
          refuse("title must be a string of at most " + MAX_TITLE_CHARS + " characters");
        }
        return json(
          await scaffoldPage(
            { ...deps, signal },
            {
              path: text(args, "path", MAX_PATH_CHARS),
              ...(typeof title === "string" ? { title } : {}),
            },
          ),
        );
      }
      refuse('kind must be "route" or "page"');
    },
  };
}
