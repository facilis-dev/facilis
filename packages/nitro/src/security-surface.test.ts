import { describe, expect, it } from "vitest";
import { parseSecuritySurface } from "@facilis.dev/core";

import { buildSecuritySurfaceDocument, securitySurfaceIssues } from "./security-surface.ts";
import { emptyAnalysis, routeFact } from "./route-metadata-test-harness.ts";

const ROUTE = routeFact({
  method: "POST",
  path: "/api/hooks",
  sourceFile: "server/api/hooks.post.ts",
  auth: "none",
  surface: {
    class: "declared",
    declarations: [
      {
        kind: "raw-route",
        reason: "signed webhook",
        source: { file: "server/api/hooks.post.ts", line: 3 },
      },
    ],
    source: { file: "server/api/hooks.post.ts", line: 3 },
    unknown: [],
    rawSqlReason: null,
    rawDb: [],
  },
});

const ANALYSIS = emptyAnalysis({
  revision: "rev-1",
  routes: [ROUTE],
  surface: {
    extensions: [],
    forbiddenImports: [
      {
        file: "server/api/x.get.ts",
        specifier: "@facilis.dev/db",
        imported: "createDb",
        source: { file: "server/api/x.get.ts", line: 2 },
      },
    ],
    dynamicCode: [],
    unknown: [],
    summary: { standard: 0, declared: 1, undeclared: 1, unknown: 0 },
    client: {
      summary: { standard: 0, declared: 1, undeclared: 0, unknown: 0 },
      declared: [
        {
          kind: "camera",
          reason: "Scan the QR code",
          source: { file: "facilis.config.ts", line: 12 },
        },
      ],
      used: [
        {
          kind: "camera",
          class: "declared",
          reason: "Scan the QR code",
          source: { file: "src/scanner.tsx", line: 8 },
        },
      ],
      mismatches: [],
      unknown: [],
    },
  },
});

describe("security-surface document (D-226)", () => {
  it("maps the analyzer facts into the versioned document", () => {
    const document = buildSecuritySurfaceDocument(ANALYSIS, "todo-app");
    expect(parseSecuritySurface(document).ok).toBe(true);
    expect(document.routes[0]?.declarations[0]?.reason).toBe("signed webhook");
    expect(document.imports[0]?.symbol).toBe("createDb");
    expect(document.summary).toEqual(ANALYSIS.surface.summary);
    expect(document.client.declared).toEqual(ANALYSIS.surface.client.declared);
    expect(document.client.used).toEqual(ANALYSIS.surface.client.used);
    expect(document.client.summary).toEqual(ANALYSIS.surface.client.summary);
  });

  it("is deterministic for the same analysis", () => {
    expect(JSON.stringify(buildSecuritySurfaceDocument(ANALYSIS, "todo-app"))).toBe(
      JSON.stringify(buildSecuritySurfaceDocument(ANALYSIS, "todo-app")),
    );
  });

  it("reports undeclared surfaces as gate issues", () => {
    const issues = securitySurfaceIssues(ANALYSIS);
    expect(issues.map((issue) => issue.code).toSorted()).toEqual(["surface-forbidden-import"]);
  });

  it("reports undeclared and unknown client capabilities with file and line", () => {
    const failing = emptyAnalysis({
      surface: {
        extensions: [],
        forbiddenImports: [],
        dynamicCode: [],
        unknown: [],
        summary: { standard: 0, declared: 0, undeclared: 1, unknown: 1 },
        client: {
          summary: { standard: 0, declared: 0, undeclared: 1, unknown: 1 },
          declared: [],
          used: [
            {
              kind: "camera",
              class: "undeclared",
              reason: null,
              source: { file: "src/scanner.ts", line: 4 },
            },
            {
              kind: null,
              class: "unknown",
              reason: null,
              source: { file: "src/display.ts", line: 7 },
            },
          ],
          mismatches: [],
          unknown: [
            {
              code: "client-capability-unknown",
              reason:
                'client capability "display-capture" is outside the v1 set (SPEC §8.9, D-20261206)',
              source: { file: "src/display.ts", line: 7 },
            },
          ],
        },
      },
    });
    const issues = securitySurfaceIssues(failing);
    const undeclared = issues.find((issue) => issue.code === "client-capability-undeclared");
    expect(undeclared?.file).toBe("src/scanner.ts");
    expect(undeclared?.line).toBe(4);
    expect(undeclared?.message).toContain('"camera"');
    const unknown = issues.find((issue) => issue.code === "client-capability-unknown");
    expect(unknown?.file).toBe("src/display.ts");
    expect(unknown?.line).toBe(7);
    expect(unknown?.message).toContain("display-capture");
  });

  it("does not fail the gate on an unused client declaration", () => {
    const unused = emptyAnalysis({
      surface: {
        extensions: [],
        forbiddenImports: [],
        dynamicCode: [],
        unknown: [],
        summary: { standard: 0, declared: 0, undeclared: 0, unknown: 0 },
        client: {
          summary: { standard: 0, declared: 0, undeclared: 0, unknown: 0 },
          declared: [
            {
              kind: "camera",
              reason: "Never used",
              source: { file: "facilis.config.ts", line: 3 },
            },
          ],
          used: [],
          mismatches: [
            {
              kind: "camera",
              code: "unused-declaration",
              source: { file: "facilis.config.ts", line: 3 },
            },
          ],
          unknown: [],
        },
      },
    });
    expect(
      securitySurfaceIssues(unused).filter((issue) => issue.code.startsWith("client-")),
    ).toEqual([]);
  });
});
