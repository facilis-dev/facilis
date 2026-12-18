/**
 * API detection for the client surface scanner (D-20261206, SPEC §8.9): API mapping to
 * candidate call sites, including getUserMedia constraints and permissions queries.
 */
import { callArguments, type AstNode } from "../ast/node.ts";
import type { ModuleGraph, ProjectFile } from "../module-graph.ts";
import type { ClientCapabilityKind } from "../types-surface.ts";
import {
  GET_USER_MEDIA_PATH,
  PERMISSIONS_QUERY_PATH,
  PERMISSION_NAME_KINDS,
  PROMPTING_PATHS,
  phase2KindOf,
} from "./client-kinds.ts";
import { CLIENT_UNKNOWN_CODE } from "./client-policy.ts";
import { resolveClientPath, type ClientScope } from "./client-resolve.ts";
import { readStaticObject } from "./static-read.ts";
import { refOf } from "./surface-shared.ts";
import type { ClientCandidate } from "./client-types.ts";

export interface DetectionState {
  readonly file: ProjectFile;
  readonly graph: ModuleGraph;
  readonly candidates: ClientCandidate[];
}

export function unknownCandidate(state: DetectionState, node: AstNode, reason: string): void {
  state.candidates.push({ type: "unknown", reason, node, source: refOf(state.file, node) });
}

export function promptCandidate(
  state: DetectionState,
  node: AstNode,
  capability: ClientCapabilityKind,
): void {
  state.candidates.push({
    type: "prompt",
    capability,
    node,
    source: refOf(state.file, node),
  });
}

function readUserMedia(state: DetectionState, node: AstNode): void {
  const constraints = callArguments(node)[0];
  const context = { graph: state.graph, file: state.file.path };
  const object = readStaticObject(constraints, context, {
    code: CLIENT_UNKNOWN_CODE,
    report: false,
  });
  if (object.structuralUnknown || constraints === undefined) {
    unknownCandidate(state, node, "getUserMedia constraints cannot be read statically");
    return;
  }
  const requested: ClientCapabilityKind[] = [];
  for (const [key, kind] of [
    ["video", "camera"],
    ["audio", "microphone"],
  ] as const) {
    const field = object.fields.get(key);
    if (field === undefined) continue;
    if (field.ok && (field.value === false || field.value === null || field.value === undefined)) {
      continue;
    }
    requested.push(kind);
  }
  if (requested.length === 0) {
    unknownCandidate(
      state,
      node,
      "getUserMedia constraints request neither video nor audio statically",
    );
    return;
  }
  for (const kind of requested) promptCandidate(state, node, kind);
}

function readPermissionsQuery(state: DetectionState, node: AstNode): void {
  const descriptor = callArguments(node)[0];
  const context = { graph: state.graph, file: state.file.path };
  const object = readStaticObject(descriptor, context, {
    code: CLIENT_UNKNOWN_CODE,
    report: false,
  });
  if (object.structuralUnknown) {
    unknownCandidate(
      state,
      node,
      "navigator.permissions.query descriptor cannot be read statically",
    );
    return;
  }
  const name = object.fields.get("name");
  if (name === undefined || !name.ok || typeof name.value !== "string") {
    unknownCandidate(
      state,
      node,
      "navigator.permissions.query permission name cannot be resolved statically",
    );
    return;
  }
  const capability = PERMISSION_NAME_KINDS[name.value];
  if (capability === undefined) {
    unknownCandidate(
      state,
      node,
      'navigator.permissions.query permission "' +
        name.value +
        '" is outside the v1 capability set',
    );
    return;
  }
  state.candidates.push({
    type: "query",
    capability,
    node,
    source: refOf(state.file, node),
  });
}

export function classifyPath(state: DetectionState, node: AstNode, path: string): void {
  if (path === GET_USER_MEDIA_PATH) {
    readUserMedia(state, node);
    return;
  }
  const single = PROMPTING_PATHS[path];
  if (single !== undefined) {
    promptCandidate(state, node, single);
    return;
  }
  if (node.type === "NewExpression" && path === "Notification") {
    promptCandidate(state, node, "notifications");
    return;
  }
  if (path === PERMISSIONS_QUERY_PATH) {
    readPermissionsQuery(state, node);
    return;
  }
  const phase2 = phase2KindOf(path);
  if (phase2 !== null) {
    unknownCandidate(
      state,
      node,
      'client capability "' + phase2 + '" is outside the v1 set (SPEC §8.9, D-20261206)',
    );
  }
}

export function classifyCallee(
  state: DetectionState,
  node: AstNode,
  callee: unknown,
  scopes: ClientScope[],
): void {
  const resolved = resolveClientPath(callee, scopes);
  if (resolved === undefined) return;
  if ("dynamic" in resolved) {
    unknownCandidate(
      state,
      node,
      "computed member access on " + resolved.dynamic + " cannot be resolved statically",
    );
    return;
  }
  classifyPath(state, node, resolved.path);
}
