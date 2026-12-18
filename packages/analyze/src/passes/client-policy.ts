/**
 * The project policy `client.capabilities` read from `facilis.config.ts`.
 *
 * Same static machinery as the server config pass: a value outside the static subset is an
 * explicit unknown, never a silent empty policy. An unreadable policy makes every prompting
 * use `unknown` (fail-closed, D-20261206).
 */
import { callArguments, identifierName, unwrapExpression, type AstNode } from "../ast/node.ts";
import { NO_SOURCE_LINES, sourceRef } from "../source.ts";
import type { StaticContext } from "../static-eval.ts";
import type { ModuleGraph, ProjectFile } from "../module-graph.ts";
import { PROJECT_LAYOUT } from "../layout.ts";
import { localInitializer } from "../module-info.ts";
import type { SourceRef, UnknownFact } from "../types.ts";
import type { ClientCapabilityDeclarationFact } from "../types-surface.ts";
import { isClientCapabilityKind } from "./client-kinds.ts";
import { resolveDefineConfig } from "./config.ts";
import {
  defaultExportExpression,
  isRecord,
  projectPath,
  readConfirmed,
  readStaticObject,
  refOf,
} from "./static-read.ts";

const CONFIG_FILE = PROJECT_LAYOUT.config.file;
export const CLIENT_UNKNOWN_CODE = "client-capability-unknown";

export interface ClientPolicyRead {
  readonly readable: boolean;
  readonly declared: readonly ClientCapabilityDeclarationFact[];
  readonly unknown: readonly UnknownFact[];
}

function unreadable(reason: string, source: SourceRef): ClientPolicyRead {
  return {
    readable: false,
    declared: [],
    unknown: [{ code: CLIENT_UNKNOWN_CODE, reason, source }],
  };
}

function readableEmpty(): ClientPolicyRead {
  return { readable: true, declared: [], unknown: [] };
}

function arrayElements(node: AstNode | undefined, file: ProjectFile): AstNode[] | undefined {
  let current = unwrapExpression(node);
  for (let depth = 0; current !== undefined && depth < 8; depth += 1) {
    if (current.type === "ArrayExpression") {
      return Array.isArray(current.elements)
        ? (current.elements as unknown[]).flatMap((item) =>
            typeof item === "object" && item !== null && typeof (item as AstNode).type === "string"
              ? [item as AstNode]
              : [],
          )
        : [];
    }
    if (current.type !== "Identifier") return undefined;
    const name = identifierName(current);
    if (name === undefined) return undefined;
    current = unwrapExpression(localInitializer(file.program, name));
  }
  return undefined;
}

interface RawEntry {
  readonly kind: unknown;
  readonly reason: unknown;
  readonly source: SourceRef;
  readonly confirmed?: { readonly at: string; readonly by: string };
}

/** Read the policy entries once from the static config; invalid entries make it unreadable. */
export function readClientPolicy(graph: ModuleGraph): ClientPolicyRead {
  const configPath = projectPath(graph.root, CONFIG_FILE);
  const file = graph.file(configPath);
  if (file === undefined) {
    return unreadable(
      CONFIG_FILE + " was not found; the client capability policy cannot be read",
      sourceRef(configPath, NO_SOURCE_LINES, 0),
    );
  }
  const context: StaticContext = { graph, file: file.path };
  const resolved = resolveDefineConfig(file);
  if (resolved.call === null) {
    return unreadable(
      resolved.reason ?? "facilis.config.ts could not be resolved statically",
      refOf(context, defaultExportExpression(file)),
    );
  }
  const root = readStaticObject(callArguments(resolved.call)[0], context, {
    code: CLIENT_UNKNOWN_CODE,
    report: false,
  });
  const clientField = root.fields.get("client");
  if (clientField === undefined) {
    if (root.structuralUnknown) {
      return unreadable(
        "the client section cannot be read statically (spread or computed key in facilis.config.ts)",
        refOf(context, defaultExportExpression(file)),
      );
    }
    return readableEmpty();
  }
  if (clientField.node === undefined) {
    return unreadable(
      "the client section cannot be read statically",
      refOf(context, clientField.node),
    );
  }
  const section = readStaticObject(clientField.node, context, {
    code: CLIENT_UNKNOWN_CODE,
    report: false,
  });
  if (section.structuralUnknown) {
    return unreadable(
      "the client section cannot be read statically",
      refOf(context, clientField.node),
    );
  }
  const capabilities = section.fields.get("capabilities");
  if (capabilities === undefined) {
    if (clientField.ok && isRecord(clientField.value)) return readableEmpty();
    return unreadable(
      "client.capabilities cannot be read statically",
      refOf(context, clientField.node),
    );
  }
  if (!capabilities.ok || !Array.isArray(capabilities.value)) {
    return unreadable(
      "client.capabilities must be a static array",
      refOf(context, capabilities.node ?? clientField.node),
    );
  }
  const raw: RawEntry[] = [];
  const elements = arrayElements(capabilities.node, file);
  if (elements === undefined) {
    for (const item of capabilities.value as unknown[]) {
      if (!isRecord(item)) {
        return unreadable(
          "client.capabilities entries must be objects with a kind and reason",
          refOf(context, capabilities.node),
        );
      }
      const confirmed = readConfirmed(item.confirmed);
      raw.push({
        kind: item.kind,
        reason: item.reason,
        source: refOf(context, capabilities.node),
        ...(confirmed === undefined ? {} : { confirmed }),
      });
    }
  } else {
    for (const element of elements) {
      const entry = readStaticObject(element, context, {
        code: CLIENT_UNKNOWN_CODE,
        report: false,
      });
      if (entry.structuralUnknown) {
        return unreadable(
          "client.capabilities entries must be static objects",
          refOf(context, element),
        );
      }
      const kind = entry.fields.get("kind");
      const reason = entry.fields.get("reason");
      if (kind === undefined || reason === undefined || !kind.ok || !reason.ok) {
        return unreadable(
          "client.capabilities entries need a static kind and reason",
          refOf(context, element),
        );
      }
      const confirmedField = entry.fields.get("confirmed");
      const confirmed =
        confirmedField?.ok === true ? readConfirmed(confirmedField.value) : undefined;
      raw.push({
        kind: kind.value,
        reason: reason.value,
        source: refOf(context, element),
        ...(confirmed === undefined ? {} : { confirmed }),
      });
    }
  }
  const seen = new Set<string>();
  const declared: ClientCapabilityDeclarationFact[] = [];
  for (const entry of raw) {
    if (!isClientCapabilityKind(entry.kind)) {
      return unreadable(
        "client.capabilities contains an unknown or non-literal kind",
        entry.source,
      );
    }
    if (typeof entry.reason !== "string" || entry.reason.trim().length === 0) {
      return unreadable(
        'client capability "' + entry.kind + '" needs a non-empty reason',
        entry.source,
      );
    }
    if (seen.has(entry.kind)) {
      return unreadable('client capability "' + entry.kind + '" is declared twice', entry.source);
    }
    seen.add(entry.kind);
    declared.push({
      kind: entry.kind,
      reason: entry.reason.trim(),
      source: entry.source,
      ...(entry.confirmed === undefined ? {} : { confirmed: entry.confirmed }),
    });
  }
  declared.sort((left, right) => left.kind.localeCompare(right.kind));
  return { readable: true, declared, unknown: [] };
}
