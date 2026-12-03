/**
 * Client network targets (§3.4 of the AST DSL contract, #251).
 *
 * The analyzer no longer forbids a network call: it classifies the URL argument. An internal
 * target keeps the page→route edge, an external origin is recorded as a fact (never a
 * diagnostic: a dependency on another origin is information, not a violation), and a target
 * the analyzer cannot read stays a page-path-static unknown so an origin is never guessed.
 */

import { callArguments, identifierName, unwrapExpression, type AstNode } from "../ast/node.ts";
import { evaluateStatic, type StaticContext } from "../static-eval.ts";
import type { UnknownFact } from "../types.ts";
import { extractPathExpression, sourceTextOf, type ExtractedPath } from "./path-expression.ts";
import { refOf } from "./static-read.ts";

export type CallTargetKind = "internal" | "external" | "dynamic";

export interface CallTarget {
  readonly kind: CallTargetKind;
  /** The route-matchable path of an internal call, or the unknown channel of a dynamic one. */
  readonly path: ExtractedPath;
  /** Canonical origin of an external call; null for internal and dynamic calls. */
  readonly origin: string | null;
  /** Source text of the URL argument, carried into the external fact. */
  readonly expression: string;
}

const ABSOLUTE_ORIGIN = /^(https?:)\/\/([^/?#]+)/i;
const PROTOCOL_RELATIVE_ORIGIN = /^\/\/([^/?#]+)/;
/** The preview base the IDE serves a project under (D-237), never part of a route template. */
const PREVIEW_BASE = /^\/preview\/\d+(?=\/|$)/;

/** Canonical origin of an absolute or protocol-relative URL; null when the value is a path. */
function originOf(value: string): string | null {
  const absolute = ABSOLUTE_ORIGIN.exec(value);
  if (absolute !== null) {
    // Scheme and host are case-insensitive; the path keeps its case, so only these are folded.
    return (absolute[1] ?? "").toLowerCase() + "//" + (absolute[2] ?? "").toLowerCase();
  }
  const relative = PROTOCOL_RELATIVE_ORIGIN.exec(value);
  return relative === null ? null : "//" + (relative[1] ?? "").toLowerCase();
}

function looksExternal(value: string): boolean {
  return /^https?:\/\//i.test(value) || value.startsWith("//");
}

/** Drop a leading preview base: the analyzer cannot know any other literal base. */
function stripPreviewBase(value: string): string {
  const match = PREVIEW_BASE.exec(value);
  if (match === null) return value;
  const rest = value.slice(match[0].length);
  return rest.length === 0 ? "/" : rest;
}

function stripKnownBase(extracted: ExtractedPath): ExtractedPath {
  const path = extracted.path === null ? null : stripPreviewBase(extracted.path);
  const staticPrefix =
    extracted.staticPrefix === null ? null : stripPreviewBase(extracted.staticPrefix);
  if (path === extracted.path && staticPrefix === extracted.staticPrefix) return extracted;
  return { ...extracted, path, staticPrefix };
}

interface InlineUrl {
  readonly value: string;
  readonly expression: string;
}

/**
 * The URL of an inline `new URL("/api/x", location.origin)`. A `Request` object, or a URL whose
 * target is not a literal, is not read: only this spelling names a target without guessing.
 */
function inlineUrl(argument: AstNode | undefined, context: StaticContext): InlineUrl | null {
  const node = unwrapExpression(argument);
  if (node === undefined || node.type !== "NewExpression") return null;
  if (identifierName(unwrapExpression(node.callee)) !== "URL") return null;
  const first = callArguments(node)[0];
  if (first === undefined) return null;
  const evaluated = evaluateStatic(first, context);
  if (!evaluated.ok || typeof evaluated.value !== "string") return null;
  return { value: evaluated.value, expression: sourceTextOf(context, node) };
}

function inlinePath(inline: InlineUrl): ExtractedPath {
  return {
    kind: "literal",
    expression: inline.expression,
    staticPrefix: inline.value.length === 0 ? null : inline.value,
    path: inline.value,
    unknown: [],
  };
}

/**
 * Classify one network call's URL argument. Internal and external targets need a readable
 * static part; a call result or variable with none stays dynamic, with the unknown channel
 * explaining why, so the classifier never invents an origin.
 */
export function classifyCallTarget(
  argument: AstNode | undefined,
  context: StaticContext,
  call: AstNode,
  code: string,
): CallTarget {
  const inline = inlineUrl(argument, context);
  // A relative URL only resolves against the current location, which the analyzer cannot know.
  const extracted =
    inline !== null && (inline.value.startsWith("/") || looksExternal(inline.value))
      ? inlinePath(inline)
      : extractPathExpression(argument, context, call, code);
  const expression = extracted.expression;
  const candidate = extracted.path ?? extracted.staticPrefix;
  if (candidate !== null) {
    const origin = originOf(candidate);
    if (origin !== null) return { kind: "external", path: extracted, origin, expression };
    // A prefix that starts like a URL but has no readable host is a partial URL, not a path.
    if (looksExternal(candidate)) {
      const unknown: UnknownFact = {
        code,
        reason: "the external origin cannot be read statically",
        source: refOf(context, call),
      };
      return {
        kind: "dynamic",
        path: { ...extracted, unknown: [...extracted.unknown, unknown] },
        origin: null,
        expression,
      };
    }
  }
  const path = stripKnownBase(extracted);
  const internal = path.path !== null || path.staticPrefix !== null;
  return { kind: internal ? "internal" : "dynamic", path, origin: null, expression };
}
