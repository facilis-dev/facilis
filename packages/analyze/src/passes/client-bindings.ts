/**
 * Binding registration for the client scanner: simple aliases, destructuring and wrappers.
 */
import {
  identifierName,
  nodeArray,
  propertyName,
  unwrapExpression,
  type AstNode,
} from "../ast/node.ts";
import {
  isFunctionNode,
  resolveClientPath,
  setClientBinding,
  type ClientScope,
} from "./client-resolve.ts";
import type { ClientWrapper } from "./client-types.ts";

export interface WrapperSink {
  readonly wrappers: ClientWrapper[];
}

function bindPatternValue(value: AstNode, path: string | null, scopes: ClientScope[]): void {
  if (value.type === "Identifier") {
    const name = identifierName(value);
    if (name !== undefined) setClientBinding(name, path, scopes);
    return;
  }
  if (value.type === "AssignmentPattern") {
    const left = value.left;
    if (typeof left === "object" && left !== null && typeof (left as AstNode).type === "string") {
      bindPatternValue(left as AstNode, path, scopes);
    }
    return;
  }
  if (value.type === "ObjectPattern") bindObjectPattern(value, path, scopes);
}

export function bindObjectPattern(
  pattern: AstNode,
  basePath: string | null,
  scopes: ClientScope[],
): void {
  for (const property of nodeArray(pattern, "properties")) {
    if (property.type !== "Property") continue;
    const key = propertyName(property);
    const value = property.value;
    if (
      typeof value !== "object" ||
      value === null ||
      typeof (value as AstNode).type !== "string"
    ) {
      continue;
    }
    const child = basePath !== null && key !== undefined ? basePath + "." + key : null;
    bindPatternValue(value as AstNode, child, scopes);
  }
}

export function registerDeclarator(
  declarator: AstNode,
  scopes: ClientScope[],
  sink: WrapperSink,
): void {
  const id = declarator.id;
  const init = declarator.init;
  if (typeof id !== "object" || id === null || typeof (id as AstNode).type !== "string") return;
  const pattern = id as AstNode;
  if (pattern.type === "Identifier") {
    const name = identifierName(pattern);
    if (name === undefined) return;
    const fn = unwrapExpression(init);
    if (fn !== undefined && isFunctionNode(fn)) {
      sink.wrappers.push({ name, node: fn });
      setClientBinding(name, null, scopes);
      return;
    }
    const resolved = resolveClientPath(init, scopes);
    setClientBinding(
      name,
      resolved !== undefined && "path" in resolved ? resolved.path : null,
      scopes,
    );
    return;
  }
  if (pattern.type === "ObjectPattern") {
    const base = resolveClientPath(init, scopes);
    bindObjectPattern(pattern, base !== undefined && "path" in base ? base.path : null, scopes);
  }
}
