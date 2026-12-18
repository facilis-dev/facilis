/**
 * The client declared-surface pass (D-20261206, SPEC §8.9).
 *
 * Resolved once per analysis: policy parsed from facilis.config.ts, every prompting API call
 * classified, the policy cross-checked, and the unused declarations reported. The build gate,
 * the IDE and the export consume these facts and never re-scan the project.
 */
import type { Diagnostic, SourceRef, UnknownFact } from "../types.ts";
import type {
  ClientCapabilityFact,
  ClientCapabilityMismatchFact,
  ClientSurfaceFacts,
  SurfaceClass,
} from "../types-surface.ts";
import type { ModuleGraph } from "../module-graph.ts";
import { error, warning } from "../diagnostics.ts";
import { classifyCandidate, type ClientDraft } from "./client-classify.ts";
import { readClientPolicy } from "./client-policy.ts";
import { scanClientFile } from "./client-scan.ts";
import { sortDiagnostics } from "./static-read.ts";
import { isTestFile, sortedFiles } from "./surface-shared.ts";

function compareSource(left: SourceRef, right: SourceRef): number {
  return left.file.localeCompare(right.file) || left.line - right.line;
}

function sortUsed(used: readonly ClientCapabilityFact[]): ClientCapabilityFact[] {
  return [...used].toSorted(
    (left, right) =>
      compareSource(left.source, right.source) || (left.kind ?? "").localeCompare(right.kind ?? ""),
  );
}

function sortMismatches(
  mismatches: readonly ClientCapabilityMismatchFact[],
): ClientCapabilityMismatchFact[] {
  return [...mismatches].toSorted(
    (left, right) =>
      left.kind.localeCompare(right.kind) ||
      left.code.localeCompare(right.code) ||
      compareSource(left.source, right.source),
  );
}

function dedupeMismatches(
  mismatches: readonly ClientCapabilityMismatchFact[],
): ClientCapabilityMismatchFact[] {
  const seen = new Set<string>();
  const out: ClientCapabilityMismatchFact[] = [];
  for (const entry of mismatches) {
    const key = [
      entry.kind,
      entry.code,
      entry.source.file,
      String(entry.source.line),
      entry.policyReason ?? "",
      entry.callSiteReason ?? "",
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

function dedupeUnknown(facts: readonly UnknownFact[]): UnknownFact[] {
  const seen = new Set<string>();
  const out: UnknownFact[] = [];
  for (const fact of facts) {
    const key = [fact.code, fact.reason, fact.source.file, String(fact.source.line)].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(fact);
  }
  return out.toSorted(
    (left, right) =>
      compareSource(left.source, right.source) || left.code.localeCompare(right.code),
  );
}

/** Compute the client surface facts once per analysis (D-20261206). */
export function buildClientSurfaceFacts(graph: ModuleGraph): {
  client: ClientSurfaceFacts;
  diagnostics: Diagnostic[];
} {
  const policy = readClientPolicy(graph);
  const byKind = new Map(policy.declared.map((entry) => [entry.kind, entry] as const));
  const draft: ClientDraft = { used: [], mismatches: [], unknown: [] };
  for (const file of sortedFiles(graph)) {
    if (file.path.startsWith("node_modules/") || isTestFile(file.path)) continue;
    const scan = scanClientFile(file, graph);
    for (const candidate of scan.candidates) {
      classifyCandidate(candidate, scan, policy, byKind, file, draft);
    }
  }
  const used = sortUsed(draft.used);
  const unknown = dedupeUnknown([...policy.unknown, ...draft.unknown]);
  const mismatches = dedupeMismatches(draft.mismatches);
  const usedKinds = new Set(used.flatMap((entry) => (entry.kind === null ? [] : [entry.kind])));
  const diagnostics: Diagnostic[] = unknown.map((fact) =>
    error(fact.code, fact.reason, fact.source),
  );
  if (policy.readable) {
    for (const declaration of policy.declared) {
      if (usedKinds.has(declaration.kind)) continue;
      mismatches.push({
        kind: declaration.kind,
        code: "unused-declaration",
        source: declaration.source,
      });
      diagnostics.push(
        warning(
          "client-capability-unused",
          'Client capability "' +
            declaration.kind +
            '" is declared in facilis.config.ts but never used; remove the declaration or wrap a call in requestClientCapability.',
          declaration.source,
        ),
      );
    }
  }
  const summary: Record<SurfaceClass, number> = {
    standard: 0,
    declared: 0,
    undeclared: 0,
    unknown: 0,
  };
  for (const entry of used) summary[entry.class] += 1;
  return {
    client: {
      summary: { ...summary },
      declared: policy.declared,
      used,
      mismatches: sortMismatches(mismatches),
      unknown,
    },
    diagnostics: sortDiagnostics(diagnostics),
  };
}
