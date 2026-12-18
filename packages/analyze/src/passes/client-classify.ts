/**
 * Classification of client capability candidates (D-20261206, SPEC §8.9).
 *
 * Four classes with D-226 semantics: a prompting API is `declared` only through the
 * requestClientCapability DSL with a matching kind and a reason equal to the policy; dynamic
 * or unsupported use is `unknown`; anything else that prompts is `undeclared`.
 */
import type { AstNode } from "../ast/node.ts";
import type { SourceRef, UnknownFact } from "../types.ts";
import type {
  ClientCapabilityFact,
  ClientCapabilityKind,
  ClientCapabilityMismatchFact,
} from "../types-surface.ts";
import type { ProjectFile } from "../module-graph.ts";
import { isClientCapabilityKind } from "./client-kinds.ts";
import { CLIENT_UNKNOWN_CODE, type ClientPolicyRead } from "./client-policy.ts";
import type {
  ClientCandidate,
  ClientDslCall,
  ClientFileScan,
  ClientSpan,
  ClientWrapper,
} from "./client-types.ts";
import { refOf, unknownFact } from "./surface-shared.ts";

export interface ClientDraft {
  readonly used: ClientCapabilityFact[];
  readonly mismatches: ClientCapabilityMismatchFact[];
  readonly unknown: UnknownFact[];
}

export interface PolicyEntry {
  readonly reason: string;
}

function containsSpan(span: ClientSpan, node: AstNode): boolean {
  return (
    typeof node.start === "number" &&
    typeof node.end === "number" &&
    span.start <= node.start &&
    node.end <= span.end
  );
}

function smallestWrapper(
  node: AstNode,
  wrappers: readonly ClientWrapper[],
): ClientWrapper | undefined {
  if (typeof node.start !== "number" || typeof node.end !== "number") return undefined;
  let best: ClientWrapper | undefined;
  let bestSize = Number.POSITIVE_INFINITY;
  for (const wrapper of wrappers) {
    const { start, end } = wrapper.node;
    if (typeof start !== "number" || typeof end !== "number") continue;
    if (start <= node.start && node.end <= end && end - start < bestSize) {
      best = wrapper;
      bestSize = end - start;
    }
  }
  return best;
}

/** Every DSL call whose request callback encloses this node, including through a wrapper. */
function enclosingDsl(
  node: AstNode,
  scan: ClientFileScan,
  seen: ReadonlySet<string>,
): ClientDslCall[] {
  const found: ClientDslCall[] = [];
  for (const dsl of scan.dslCalls) {
    if (dsl.spans.some((span) => containsSpan(span, node))) found.push(dsl);
  }
  const wrapper = smallestWrapper(node, scan.wrappers);
  if (wrapper !== undefined && !seen.has(wrapper.name)) {
    const next = new Set(seen);
    next.add(wrapper.name);
    for (const call of scan.callSites.get(wrapper.name) ?? []) {
      for (const dsl of enclosingDsl(call, scan, next)) {
        if (!found.includes(dsl)) found.push(dsl);
      }
    }
  }
  return found;
}

function dslSize(dsl: ClientDslCall): number {
  const { start, end } = dsl.node;
  return typeof start === "number" && typeof end === "number"
    ? end - start
    : Number.POSITIVE_INFINITY;
}

function classifyPrompt(
  capability: ClientCapabilityKind,
  node: AstNode,
  source: SourceRef,
  scan: ClientFileScan,
  policy: ClientPolicyRead,
  byKind: ReadonlyMap<ClientCapabilityKind, PolicyEntry>,
  file: ProjectFile,
  draft: ClientDraft,
): void {
  if (!policy.readable) {
    draft.used.push({ kind: capability, class: "unknown", reason: null, source });
    return;
  }
  const contexts = enclosingDsl(node, scan, new Set());
  const matching = contexts.filter((entry) => entry.kind === capability);
  if (matching.length > 0) {
    const dsl = matching.reduce((best, current) =>
      dslSize(current) < dslSize(best) ? current : best,
    );
    if (dsl.reasonState === "dynamic") {
      draft.used.push({ kind: capability, class: "unknown", reason: null, source });
      draft.unknown.push(
        unknownFact(
          CLIENT_UNKNOWN_CODE,
          "requestClientCapability reason cannot be resolved statically",
          refOf(file, dsl.reasonNode ?? dsl.node),
        ),
      );
      return;
    }
    const policyEntry = byKind.get(capability);
    if (dsl.reasonState !== "literal") {
      draft.used.push({ kind: capability, class: "undeclared", reason: null, source });
      if (policyEntry === undefined) {
        draft.mismatches.push({ kind: capability, code: "undeclared-kind", source });
      } else {
        draft.mismatches.push({
          kind: capability,
          code: "reason-mismatch",
          source,
          policyReason: policyEntry.reason,
        });
      }
      return;
    }
    const callSiteReason = dsl.reason ?? "";
    if (policyEntry === undefined) {
      draft.used.push({ kind: capability, class: "undeclared", reason: callSiteReason, source });
      draft.mismatches.push({
        kind: capability,
        code: "undeclared-kind",
        source,
        ...(callSiteReason.length === 0 ? {} : { callSiteReason }),
      });
      return;
    }
    if (policyEntry.reason !== callSiteReason) {
      draft.used.push({ kind: capability, class: "undeclared", reason: callSiteReason, source });
      draft.mismatches.push({
        kind: capability,
        code: "reason-mismatch",
        source,
        policyReason: policyEntry.reason,
        callSiteReason,
      });
      return;
    }
    draft.used.push({ kind: capability, class: "declared", reason: callSiteReason, source });
    return;
  }
  const dynamic = contexts.find((entry) => entry.kind === null);
  if (dynamic !== undefined) {
    draft.used.push({ kind: capability, class: "unknown", reason: null, source });
    draft.unknown.push(
      unknownFact(
        CLIENT_UNKNOWN_CODE,
        "requestClientCapability kind cannot be resolved statically",
        refOf(file, dynamic.kindNode ?? dynamic.node),
      ),
    );
    return;
  }
  const outside = contexts.find(
    (entry) => entry.kind !== null && !isClientCapabilityKind(entry.kind),
  );
  if (outside !== undefined && outside.kind !== null) {
    draft.used.push({ kind: capability, class: "unknown", reason: null, source });
    draft.unknown.push(
      unknownFact(
        CLIENT_UNKNOWN_CODE,
        'client capability kind "' +
          outside.kind +
          '" is outside the v1 set (SPEC §8.9, D-20261206)',
        refOf(file, outside.kindNode ?? outside.node),
      ),
    );
    return;
  }
  draft.used.push({ kind: capability, class: "undeclared", reason: null, source });
}

export function classifyCandidate(
  candidate: ClientCandidate,
  scan: ClientFileScan,
  policy: ClientPolicyRead,
  byKind: ReadonlyMap<ClientCapabilityKind, PolicyEntry>,
  file: ProjectFile,
  draft: ClientDraft,
): void {
  if (candidate.type === "prompt") {
    classifyPrompt(
      candidate.capability,
      candidate.node,
      candidate.source,
      scan,
      policy,
      byKind,
      file,
      draft,
    );
    return;
  }
  if (candidate.type === "query") {
    draft.used.push({
      kind: candidate.capability,
      class: "standard",
      reason: null,
      source: candidate.source,
    });
    return;
  }
  draft.used.push({ kind: null, class: "unknown", reason: null, source: candidate.source });
  draft.unknown.push(unknownFact(CLIENT_UNKNOWN_CODE, candidate.reason, candidate.source));
}
