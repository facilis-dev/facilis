import { describe, expect, it } from "vitest";

import { analyzeProject } from "../analyze.ts";
import { createOxcParser } from "../node.ts";

const DSL = 'import { requestClientCapability } from "@facilis.dev/core/client";\n';

function analyze(files: Record<string, string>) {
  return analyzeProject({
    files: new Map(Object.entries(files)),
    parser: createOxcParser(),
  });
}

function config(entries: string[] = []): string {
  const section =
    entries.length === 0 ? "" : "  client: { capabilities: [" + entries.join(", ") + "] },\n";
  return (
    'import { defineConfig } from "@facilis.dev/core";\n' +
    "export default defineConfig({\n" +
    section +
    "});\n"
  );
}

function scan(files: Record<string, string>) {
  const analysis = analyze({
    "facilis.config.ts": config(),
    "src/scanner.ts": files.source ?? "",
    ...(files.extra === undefined ? {} : { "src/scanner.test.ts": files.extra }),
  });
  return analysis.surface.client;
}

describe("client capability surface (D-20261206)", () => {
  it("classifies a direct prompting call as undeclared", () => {
    const client = scan({
      source:
        "export function scan() {\n" +
        "  return navigator.mediaDevices.getUserMedia({ video: true });\n" +
        "}\n",
    });
    expect(client.declared).toEqual([]);
    expect(client.used).toEqual([
      {
        kind: "camera",
        class: "undeclared",
        reason: null,
        source: { file: "src/scanner.ts", line: 2 },
      },
    ]);
    expect(client.summary).toEqual({ standard: 0, declared: 0, undeclared: 1, unknown: 0 });
    expect(client.mismatches).toEqual([]);
  });

  it("classifies a DSL call with the policy reason as declared", () => {
    const analysis = analyze({
      "facilis.config.ts": config(['{ kind: "camera", reason: "Scan the QR code" }']),
      "src/scanner.ts":
        DSL +
        "export function scan() {\n" +
        '  return requestClientCapability("camera", {\n' +
        '    reason: "Scan the QR code",\n' +
        "    request: () => navigator.mediaDevices.getUserMedia({ video: true }),\n" +
        "  });\n" +
        "}\n",
    });
    const client = analysis.surface.client;
    expect(client.declared).toEqual([
      {
        kind: "camera",
        reason: "Scan the QR code",
        source: { file: "facilis.config.ts", line: 3 },
      },
    ]);
    expect(client.used).toEqual([
      {
        kind: "camera",
        class: "declared",
        reason: "Scan the QR code",
        source: { file: "src/scanner.ts", line: 5 },
      },
    ]);
    expect(client.summary).toEqual({ standard: 0, declared: 1, undeclared: 0, unknown: 0 });
    expect(client.mismatches).toEqual([]);
  });

  it("resolves aliases, destructuring and a same-module wrapper", () => {
    const source =
      DSL +
      "const md = navigator.mediaDevices;\n" +
      "const { clipboard } = navigator;\n" +
      "const { getUserMedia } = navigator.mediaDevices;\n" +
      "function getVideo() {\n" +
      "  return md.getUserMedia({ video: true });\n" +
      "}\n" +
      "export function scan() {\n" +
      '  requestClientCapability("camera", { reason: "R", request: () => md.getUserMedia({ video: true }) });\n' +
      '  requestClientCapability("clipboard-read", { reason: "R", request: () => clipboard.readText() });\n' +
      '  requestClientCapability("camera", { reason: "R", request: () => getUserMedia({ video: true }) });\n' +
      '  requestClientCapability("camera", { reason: "R", request: () => getVideo() });\n' +
      "}\n";
    const client = analyze({
      "facilis.config.ts": config([
        '{ kind: "camera", reason: "R" }',
        '{ kind: "clipboard-read", reason: "R" }',
      ]),
      "src/scanner.ts": source,
    }).surface.client;
    expect(client.used.map((entry) => [entry.kind, entry.class])).toEqual([
      ["camera", "declared"],
      ["camera", "declared"],
      ["clipboard-read", "declared"],
      ["camera", "declared"],
    ]);
    expect(client.summary).toEqual({ standard: 0, declared: 4, undeclared: 0, unknown: 0 });
  });

  it("reports dynamic member access and unsupported phase-2 APIs as unknown", () => {
    const client = scan({
      source:
        'const method = "getUserMedia";\n' +
        "navigator.mediaDevices[method]({ video: true });\n" +
        "navigator.mediaDevices.getDisplayMedia({ video: true });\n" +
        "navigator.usb.requestDevice({ filters: [] });\n",
    });
    expect(client.used.every((entry) => entry.class === "unknown")).toBe(true);
    expect(client.used.every((entry) => entry.kind === null)).toBe(true);
    expect(client.summary.unknown).toBe(3);
    const reasons = client.unknown.map((fact) => fact.reason).join(" | ");
    expect(reasons).toContain("computed member access on navigator.mediaDevices");
    expect(reasons).toContain('"display-capture"');
    expect(reasons).toContain('"usb"');
  });

  it("reports a dynamic DSL kind or reason as unknown", () => {
    const dynamicKind = analyze({
      "facilis.config.ts": config(['{ kind: "camera", reason: "R" }']),
      "src/scanner.ts":
        DSL +
        'const kind = "camera";\n' +
        "export function scan() {\n" +
        "  return requestClientCapability(kind, {\n" +
        '    reason: "R",\n' +
        "    request: () => navigator.mediaDevices.getUserMedia({ video: true }),\n" +
        "  });\n" +
        "}\n",
    }).surface.client;
    expect(dynamicKind.used[0]).toMatchObject({ kind: "camera", class: "unknown" });
    expect(dynamicKind.unknown.map((fact) => fact.reason)).toContain(
      "requestClientCapability kind cannot be resolved statically",
    );

    const dynamicReason = analyze({
      "facilis.config.ts": config(['{ kind: "camera", reason: "R" }']),
      "src/scanner.ts":
        DSL +
        'const reason = "R";\n' +
        "export function scan() {\n" +
        '  return requestClientCapability("camera", {\n' +
        "    reason,\n" +
        "    request: () => navigator.mediaDevices.getUserMedia({ video: true }),\n" +
        "  });\n" +
        "}\n",
    }).surface.client;
    expect(dynamicReason.used[0]).toMatchObject({ kind: "camera", class: "unknown" });
    expect(dynamicReason.unknown.map((fact) => fact.reason)).toContain(
      "requestClientCapability reason cannot be resolved statically",
    );
  });

  it("classifies permissions.query as standard and an unknown name as unknown", () => {
    const client = scan({
      source:
        "export function scan() {\n" +
        '  navigator.permissions.query({ name: "camera" });\n' +
        '  navigator.permissions.query({ name: "push" });\n' +
        "}\n",
    });
    expect(client.used[0]).toEqual({
      kind: "camera",
      class: "standard",
      reason: null,
      source: { file: "src/scanner.ts", line: 2 },
    });
    expect(client.used[1]).toMatchObject({ kind: null, class: "unknown" });
    expect(client.unknown[0]?.reason).toContain('"push"');
    expect(client.summary).toEqual({ standard: 1, declared: 0, undeclared: 0, unknown: 1 });
  });

  it("reports unused declarations as a warning and a mismatch", () => {
    const analysis = analyze({
      "facilis.config.ts": config(['{ kind: "camera", reason: "R" }']),
      "src/scanner.ts": "export const value = 1;\n",
    });
    const client = analysis.surface.client;
    expect(client.declared).toHaveLength(1);
    expect(client.used).toEqual([]);
    expect(client.mismatches).toEqual([
      {
        kind: "camera",
        code: "unused-declaration",
        source: { file: "facilis.config.ts", line: 3 },
      },
    ]);
    const unused = analysis.diagnostics.filter(
      (entry) => entry.code === "client-capability-unused",
    );
    expect(unused).toHaveLength(1);
    expect(unused[0]?.severity).toBe("warning");
    expect(client.summary).toEqual({ standard: 0, declared: 0, undeclared: 0, unknown: 0 });
  });

  it("reports reason mismatches and undeclared DSL kinds", () => {
    const mismatch = analyze({
      "facilis.config.ts": config(['{ kind: "camera", reason: "Policy reason" }']),
      "src/scanner.ts":
        DSL +
        "export function scan() {\n" +
        '  return requestClientCapability("camera", {\n' +
        '    reason: "Call reason",\n' +
        "    request: () => navigator.mediaDevices.getUserMedia({ video: true }),\n" +
        "  });\n" +
        "}\n",
    }).surface.client;
    expect(mismatch.used[0]).toMatchObject({ class: "undeclared", reason: "Call reason" });
    expect(mismatch.mismatches).toEqual([
      {
        kind: "camera",
        code: "reason-mismatch",
        source: { file: "src/scanner.ts", line: 5 },
        policyReason: "Policy reason",
        callSiteReason: "Call reason",
      },
    ]);

    const undeclaredKind = analyze({
      "facilis.config.ts": config(),
      "src/scanner.ts":
        DSL +
        "export function scan() {\n" +
        '  return requestClientCapability("camera", {\n' +
        '    reason: "Call reason",\n' +
        "    request: () => navigator.mediaDevices.getUserMedia({ video: true }),\n" +
        "  });\n" +
        "}\n",
    }).surface.client;
    expect(undeclaredKind.used[0]).toMatchObject({ class: "undeclared", reason: "Call reason" });
    expect(undeclaredKind.mismatches).toEqual([
      {
        kind: "camera",
        code: "undeclared-kind",
        source: { file: "src/scanner.ts", line: 5 },
        callSiteReason: "Call reason",
      },
    ]);
  });

  it("classifies a kind/API mismatch as undeclared", () => {
    const analysis = analyze({
      "facilis.config.ts": config([
        '{ kind: "microphone", reason: "R" }',
        '{ kind: "camera", reason: "R" }',
      ]),
      "src/scanner.ts":
        DSL +
        "export function scan() {\n" +
        '  return requestClientCapability("microphone", {\n' +
        '    reason: "R",\n' +
        "    request: () => navigator.mediaDevices.getUserMedia({ video: true }),\n" +
        "  });\n" +
        "}\n",
    });
    const client = analysis.surface.client;
    expect(client.used).toHaveLength(1);
    expect(client.used[0]).toMatchObject({ kind: "camera", class: "undeclared" });
    expect(
      analysis.diagnostics.some(
        (entry) =>
          entry.code === "client-capability-unused" && entry.message.includes('"microphone"'),
      ),
    ).toBe(true);
  });

  it("treats an unreadable or computed config as unknown", () => {
    const client = analyze({
      "facilis.config.ts":
        'import { defineConfig } from "@facilis.dev/core";\n' +
        "const caps = computeCaps();\n" +
        "export default defineConfig({ client: { capabilities: caps } });\n",
      "src/scanner.ts": "navigator.mediaDevices.getUserMedia({ video: true });\n",
    }).surface.client;
    expect(client.declared).toEqual([]);
    expect(client.used[0]).toMatchObject({ kind: "camera", class: "unknown" });
    expect(client.unknown[0]?.code).toBe("client-capability-unknown");
    expect(client.unknown[0]?.reason).toContain("client.capabilities");
  });

  it("splits getUserMedia video and audio into two capabilities", () => {
    const client = scan({
      source: "navigator.mediaDevices.getUserMedia({ video: true, audio: true });\n",
    });
    expect(client.used.map((entry) => entry.kind)).toEqual(["camera", "microphone"]);
    expect(client.used.every((entry) => entry.class === "undeclared")).toBe(true);
    expect(client.summary.undeclared).toBe(2);
  });

  it("compares trimmed reasons and never reports test files", () => {
    const analysis = analyze({
      "facilis.config.ts": config(['{ kind: "camera", reason: "  Scan  " }']),
      "src/scanner.ts":
        DSL +
        'requestClientCapability("camera", {\n' +
        '  reason: "Scan",\n' +
        "  request: () => navigator.mediaDevices.getUserMedia({ video: true }),\n" +
        "});\n",
      "src/scanner.test.ts": "navigator.mediaDevices.getUserMedia({ video: true });\n",
      "src/scanner.spec.ts": "navigator.clipboard.readText();\n",
    });
    const client = analysis.surface.client;
    expect(client.declared[0]?.reason).toBe("Scan");
    expect(client.used).toEqual([
      {
        kind: "camera",
        class: "declared",
        reason: "Scan",
        source: { file: "src/scanner.ts", line: 4 },
      },
    ]);
    expect(client.unknown).toEqual([]);
  });

  it("keeps confirmed provenance on a policy declaration", () => {
    const confirmed = { at: "2026-12-18T21:00:00Z", by: "user:1" };
    const client = analyze({
      "facilis.config.ts": config([
        '{ kind: "camera", reason: "R", confirmed: { at: "' +
          confirmed.at +
          '", by: "' +
          confirmed.by +
          '" } }',
      ]),
      "src/scanner.ts": "",
    }).surface.client;
    expect(client.declared).toEqual([
      {
        kind: "camera",
        reason: "R",
        source: { file: "facilis.config.ts", line: 3 },
        confirmed,
      },
    ]);
  });

  it("is deterministic for the same project", () => {
    const files = {
      "facilis.config.ts": config(['{ kind: "camera", reason: "R" }']),
      "src/scanner.ts": "navigator.mediaDevices.getUserMedia({ video: true, audio: true });\n",
    };
    const first = analyze(files).surface.client;
    const second = analyze(files).surface.client;
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});
