/**
 * Shared types of the client surface scan/classification (D-20261206, SPEC §8.9).
 */
import type { AstNode } from "../ast/node.ts";
import type { SourceRef } from "../types.ts";
import type { ClientCapabilityKind } from "../types-surface.ts";

export interface ClientSpan {
  readonly start: number;
  readonly end: number;
}

export interface ClientDslCall {
  readonly node: AstNode;
  /** Literal kind argument, or null when it is dynamic. */
  readonly kind: string | null;
  readonly kindNode: AstNode | undefined;
  readonly reason: string | null;
  readonly reasonState: "literal" | "missing" | "empty" | "dynamic";
  readonly reasonNode: AstNode | undefined;
  readonly spans: readonly ClientSpan[];
}

export interface ClientWrapper {
  readonly name: string;
  readonly node: AstNode;
}

export type ClientCandidate =
  | {
      readonly type: "prompt";
      readonly capability: ClientCapabilityKind;
      readonly node: AstNode;
      readonly source: SourceRef;
    }
  | {
      readonly type: "query";
      readonly capability: ClientCapabilityKind;
      readonly node: AstNode;
      readonly source: SourceRef;
    }
  | {
      readonly type: "unknown";
      readonly reason: string;
      readonly node: AstNode;
      readonly source: SourceRef;
    };

export interface ClientFileScan {
  readonly candidates: readonly ClientCandidate[];
  readonly dslCalls: readonly ClientDslCall[];
  readonly wrappers: readonly ClientWrapper[];
  readonly callSites: ReadonlyMap<string, readonly AstNode[]>;
}
