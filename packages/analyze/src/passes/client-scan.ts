/**
 * AST scan for browser capability call sites (D-20261206, SPEC §8.9).
 *
 * The scan collects candidates, DSL declarations and local wrapper call sites from one file;
 * classification (classes, cross-check, unused declarations) lives in client-classify.ts so
 * both steps share the static policy.
 */
import {
  callArguments,
  identifierName,
  literalString,
  nodeArray,
  unwrapExpression,
  type AstNode,
} from "../ast/node.ts";
import type { ModuleGraph, ProjectFile } from "../module-graph.ts";
import { registerDeclarator } from "./client-bindings.ts";
import { classifyCallee, type DetectionState } from "./client-detect.ts";
import { CLIENT_DSL_IMPORT, CLIENT_DSL_SPECIFIER } from "./client-kinds.ts";
import { CLIENT_UNKNOWN_CODE } from "./client-policy.ts";
import {
  childNodes,
  isFunctionNode,
  popScope,
  pushScope,
  resolveFunctionNode,
  type ClientScope,
} from "./client-resolve.ts";
import type {
  ClientCandidate,
  ClientDslCall,
  ClientFileScan,
  ClientSpan,
  ClientWrapper,
} from "./client-types.ts";
import { readStaticObject } from "./static-read.ts";

interface ScanState extends DetectionState {
  readonly dslLocals: ReadonlySet<string>;
  readonly dslCalls: ClientDslCall[];
  readonly wrappers: ClientWrapper[];
  readonly callSites: Map<string, AstNode[]>;
}

function readDslCall(node: AstNode, state: ScanState): ClientDslCall {
  const args = callArguments(node);
  const kindNode = unwrapExpression(args[0]);
  const kind = literalString(kindNode) ?? null;
  const context = { graph: state.graph, file: state.file.path };
  const options = readStaticObject(args[1], context, {
    code: CLIENT_UNKNOWN_CODE,
    report: false,
  });
  const reasonField = options.fields.get("reason");
  const reasonNode = reasonField?.node;
  let reason: string | null = null;
  let reasonState: ClientDslCall["reasonState"] = "missing";
  if (reasonField !== undefined) {
    const literalNode = unwrapExpression(reasonNode);
    if (!reasonField.ok || literalNode?.type !== "Literal") {
      reasonState = "dynamic";
    } else if (typeof reasonField.value === "string") {
      const trimmed = reasonField.value.trim();
      if (trimmed.length === 0) reasonState = "empty";
      else {
        reason = trimmed;
        reasonState = "literal";
      }
    } else {
      reasonState = "empty";
    }
  }
  const requestField = options.fields.get("request");
  const spans: ClientSpan[] = [];
  if (requestField?.node !== undefined) {
    const fn = resolveFunctionNode(state.file, requestField.node);
    if (fn !== undefined && typeof fn.start === "number" && typeof fn.end === "number") {
      spans.push({ start: fn.start, end: fn.end });
    }
  }
  return { node, kind, kindNode, reason, reasonState, reasonNode, spans };
}

function handleCall(node: AstNode, scopes: ClientScope[], state: ScanState): void {
  const callee = unwrapExpression(node.callee);
  const name = callee?.type === "Identifier" ? identifierName(callee) : undefined;
  if (name !== undefined) {
    if (state.dslLocals.has(name)) {
      state.dslCalls.push(readDslCall(node, state));
      return;
    }
    const existing = state.callSites.get(name);
    if (existing === undefined) state.callSites.set(name, [node]);
    else existing.push(node);
  }
  classifyCallee(state, node, node.callee, scopes);
}

function walk(node: AstNode, scopes: ClientScope[], state: ScanState): void {
  let pushed = false;
  if (node.type === "Program" || isFunctionNode(node) || node.type === "BlockStatement") {
    pushScope(scopes);
    pushed = true;
  }
  if (node.type === "VariableDeclaration") {
    for (const declarator of nodeArray(node, "declarations")) {
      registerDeclarator(declarator, scopes, state);
    }
  } else if (node.type === "FunctionDeclaration") {
    const name = identifierName(node.id);
    if (name !== undefined) state.wrappers.push({ name, node });
  } else if (node.type === "CallExpression") {
    handleCall(node, scopes, state);
  } else if (node.type === "NewExpression") {
    classifyCallee(state, node, node.callee, scopes);
  }
  for (const child of childNodes(node)) walk(child, scopes, state);
  if (pushed) popScope(scopes);
}

/** Scan one parsed module for capability call sites, DSL calls and local wrappers. */
export function scanClientFile(file: ProjectFile, graph: ModuleGraph): ClientFileScan {
  const dslLocals = new Set(
    file.module.imports
      .filter(
        (entry) => entry.specifier === CLIENT_DSL_SPECIFIER && entry.imported === CLIENT_DSL_IMPORT,
      )
      .map((entry) => entry.local),
  );
  const state: ScanState = {
    file,
    graph,
    dslLocals,
    candidates: [] as ClientCandidate[],
    dslCalls: [],
    wrappers: [],
    callSites: new Map(),
  };
  walk(file.program, [], state);
  return {
    candidates: state.candidates,
    dslCalls: state.dslCalls,
    wrappers: state.wrappers,
    callSites: state.callSites,
  };
}
