/**
 * The client section of the security-surface document and its build-gate issues
 * (D-20261206, SPEC §8.9).
 *
 * Reads the analyzer facts only: no second classification here, so the build gate, the
 * artifact and the IDE cannot disagree.
 */
import type { Analysis } from "@facilis.dev/analyze";
import type { SecuritySurfaceClient } from "@facilis.dev/core";

import type { SurfaceGateIssue } from "./security-surface.ts";

function bySource(
  left: { source: { file: string; line: number } },
  right: { source: { file: string; line: number } },
): number {
  return left.source.file.localeCompare(right.source.file) || left.source.line - right.source.line;
}

export function mapClientSurface(analysis: Analysis): SecuritySurfaceClient {
  const client = analysis.surface.client;
  return {
    summary: { ...client.summary },
    declared: client.declared
      .map((entry) => ({
        kind: entry.kind,
        reason: entry.reason,
        source: { file: entry.source.file, line: entry.source.line },
        ...(entry.confirmed === undefined ? {} : { confirmed: entry.confirmed }),
      }))
      .toSorted((left, right) => left.kind.localeCompare(right.kind)),
    used: client.used
      .map((entry) => ({
        kind: entry.kind,
        class: entry.class,
        reason: entry.reason,
        source: { file: entry.source.file, line: entry.source.line },
      }))
      .toSorted(
        (left, right) => bySource(left, right) || (left.kind ?? "").localeCompare(right.kind ?? ""),
      ),
    mismatches: client.mismatches
      .map((entry) => ({
        kind: entry.kind,
        code: entry.code,
        source: { file: entry.source.file, line: entry.source.line },
        ...(entry.policyReason === undefined ? {} : { policyReason: entry.policyReason }),
        ...(entry.callSiteReason === undefined ? {} : { callSiteReason: entry.callSiteReason }),
      }))
      .toSorted(
        (left, right) =>
          left.kind.localeCompare(right.kind) ||
          left.code.localeCompare(right.code) ||
          bySource(left, right),
      ),
    unknown: client.unknown
      .map((entry) => ({
        code: entry.code,
        reason: entry.reason,
        source: { file: entry.source.file, line: entry.source.line },
      }))
      .toSorted((left, right) => bySource(left, right) || left.code.localeCompare(right.code)),
  };
}

/** Undeclared and unknown client capability uses fail the production build. */
export function clientSurfaceIssues(analysis: Analysis): SurfaceGateIssue[] {
  const issues: SurfaceGateIssue[] = [];
  for (const usage of analysis.surface.client.used) {
    if (usage.class !== "undeclared" && usage.class !== "unknown") continue;
    const location = usage.source.file + ":" + usage.source.line;
    if (usage.class === "undeclared") {
      const capability = usage.kind ?? "unknown";
      issues.push({
        code: "client-capability-undeclared",
        message:
          'Client capability "' +
          capability +
          '" at ' +
          location +
          ' is undeclared (D-20261206); declare it in facilis.config.ts client.capabilities and wrap the call in requestClientCapability("' +
          capability +
          '", { reason, request }) from @facilis.dev/core/client.',
        file: usage.source.file,
        line: usage.source.line,
      });
      continue;
    }
    const reasons = analysis.surface.client.unknown
      .filter(
        (entry) =>
          entry.source.file === usage.source.file && entry.source.line === usage.source.line,
      )
      .map((entry) => entry.reason);
    const detail = reasons.length === 0 ? "" : ": " + reasons.join("; ");
    const label =
      usage.kind === null ? "Client capability" : 'Client capability "' + usage.kind + '"';
    issues.push({
      code: "client-capability-unknown",
      message:
        label +
        " at " +
        location +
        " is unknown" +
        detail +
        " (D-20261206); remove the dynamic access or route a v1 capability through requestClientCapability.",
      file: usage.source.file,
      line: usage.source.line,
    });
  }
  return issues;
}
