/**
 * Client reference resolution: navigator/Notification chains, simple aliases and destructuring.
 *
 * The scanner resolves only what it can see in the module: a binding that is not a client
 * path shadows an outer name, and a computed member on a client chain is reported as dynamic
 * so the caller marks the use `unknown` instead of guessing (D-20261206).
 */
import {
  identifierName,
  isAstNode,
  memberName,
  unwrapExpression,
  type AstNode,
} from "../ast/node.ts";
import { localInitializer } from "../module-info.ts";
import type { ProjectFile } from "../module-graph.ts";
import { findDeclaration } from "./static-read.ts";
import { isClientRoot, type ResolvedClientPath } from "./client-kinds.ts";

/** One lexical scope: a name maps to a client path, or to null when it shadows one. */
export type ClientScope = Map<string, string | null>;

export function pushScope(scopes: ClientScope[]): void {
  scopes.push(new Map());
}

export function popScope(scopes: ClientScope[]): void {
  scopes.pop();
}

function lookupBinding(
  name: string,
  scopes: ClientScope[],
): { readonly known: boolean; readonly path: string | null } {
  for (let index = scopes.length - 1; index >= 0; index -= 1) {
    const scope = scopes[index];
    if (scope !== undefined && scope.has(name)) {
      return { known: true, path: scope.get(name) ?? null };
    }
  }
  return { known: false, path: null };
}

export function setClientBinding(name: string, path: string | null, scopes: ClientScope[]): void {
  const current = scopes[scopes.length - 1];
  if (current !== undefined) current.set(name, path);
}

export function resolveClientPath(value: unknown, scopes: ClientScope[]): ResolvedClientPath {
  const node = unwrapExpression(value);
  if (node === undefined) return undefined;
  if (node.type === "Identifier") {
    const name = identifierName(node);
    if (name === undefined) return undefined;
    const binding = lookupBinding(name, scopes);
    if (binding.known) return binding.path === null ? undefined : { path: binding.path };
    if (name === "navigator" || name === "Notification") return { path: name };
    return undefined;
  }
  if (node.type !== "MemberExpression") return undefined;
  const object = resolveClientPath(node.object, scopes);
  const property = memberName(node);
  if (node.computed === true && property === undefined) {
    if (object === undefined) return undefined;
    if ("dynamic" in object) return object;
    return isClientRoot(object.path) ? { dynamic: object.path } : undefined;
  }
  if (property === undefined || object === undefined) return undefined;
  if ("dynamic" in object) return object;
  return { path: object.path + "." + property };
}

export function isFunctionNode(node: AstNode | undefined): boolean {
  return (
    node !== undefined &&
    (node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression")
  );
}

/** Resolve a call-site value to its same-module function body (a wrapper or the request callback). */
export function resolveFunctionNode(file: ProjectFile, value: unknown): AstNode | undefined {
  const node = unwrapExpression(value);
  if (node === undefined) return undefined;
  if (isFunctionNode(node)) return node;
  if (node.type !== "Identifier") return undefined;
  const name = identifierName(node);
  if (name === undefined) return undefined;
  const declaration = findDeclaration(file.program, name);
  if (declaration !== undefined && isFunctionNode(declaration)) return declaration;
  const initializer = unwrapExpression(localInitializer(file.program, name));
  return initializer !== undefined && isFunctionNode(initializer) ? initializer : undefined;
}

export function childNodes(node: AstNode): AstNode[] {
  const out: AstNode[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === "parent") continue;
    if (Array.isArray(value)) {
      for (const item of value) if (isAstNode(item)) out.push(item);
    } else if (isAstNode(value)) {
      out.push(value);
    }
  }
  return out;
}
