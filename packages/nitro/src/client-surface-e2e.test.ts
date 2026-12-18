import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseSecuritySurface, serializeSecuritySurface } from "@facilis.dev/core";

import { analyzeProjectRoutes } from "./route-metadata.ts";
import { buildSecuritySurfaceDocument, securitySurfaceIssues } from "./security-surface.ts";
import { facilis, type FacilisVitePlugin } from "./vite.ts";

const ROOT = fileURLToPath(
  new URL("../test-fixtures/client-surface-project/", import.meta.url),
).replace(/\/$/, "");

type HookFn = (this: unknown, ...args: unknown[]) => unknown;

function pluginFor(command: "build" | "serve"): FacilisVitePlugin {
  const plugin = facilis()[0];
  (plugin.configResolved as HookFn).call({}, { root: ROOT, command });
  return plugin;
}

describe("client surface end to end (D-20261206, epic #312)", () => {
  const analysis = analyzeProjectRoutes(ROOT);

  it("classifies the fixture and leaves test files out of the facts", () => {
    expect(analysis).toBeDefined();
    if (analysis === undefined) return;
    const client = analysis.surface.client;
    expect(client.declared.map((entry) => entry.kind)).toEqual(["camera", "microphone"]);
    expect(client.summary).toEqual({ standard: 0, declared: 2, undeclared: 1, unknown: 0 });
    expect(
      client.used.some(
        (entry) =>
          entry.class === "undeclared" &&
          entry.kind === "camera" &&
          entry.source.file.endsWith("src/undeclared.ts") &&
          entry.source.line === 2,
      ),
    ).toBe(true);
    expect(client.unknown).toEqual([]);
    expect(client.mismatches).toEqual([]);
  });

  it("fails a production build with file:line and the capability", async () => {
    const plugin = pluginFor("build");
    let failure = "";
    const context = {
      warn: () => {},
      error: (message: string) => {
        failure = message;
        throw new Error(message);
      },
    };
    await expect((plugin.buildStart as HookFn).call(context)).rejects.toThrow();
    expect(failure).toContain("src/undeclared.ts:2");
    expect(failure).toContain('"camera"');
  });

  it("warns in dev instead of failing, so the server still serves", async () => {
    const plugin = pluginFor("serve");
    const warnings: string[] = [];
    const context = {
      warn: (message: string) => warnings.push(message),
      error: () => {
        throw new Error("dev must not fail the build");
      },
    };
    await (plugin.buildStart as HookFn).call(context);
    expect(
      warnings.some(
        (message) => message.includes("src/undeclared.ts:2") && message.includes("camera"),
      ),
    ).toBe(true);
  });

  it("reports the undeclared client capability as a gate issue with file and line", () => {
    if (analysis === undefined) throw new Error("fixture analysis missing");
    const issue = securitySurfaceIssues(analysis).find(
      (entry) => entry.code === "client-capability-undeclared",
    );
    expect(issue).toBeDefined();
    expect(issue?.file).toContain("src/undeclared.ts");
    expect(issue?.line).toBe(2);
    expect(issue?.message).toContain('"camera"');
  });

  it("exports byte-identical client sections for the same commit", () => {
    const first = analyzeProjectRoutes(ROOT);
    const second = analyzeProjectRoutes(ROOT);
    if (first === undefined || second === undefined) throw new Error("fixture analysis missing");
    const document = buildSecuritySurfaceDocument(first, "client-fixture");
    const again = buildSecuritySurfaceDocument(second, "client-fixture");
    expect(parseSecuritySurface(document).ok).toBe(true);
    expect(JSON.stringify(document.client)).toBe(JSON.stringify(again.client));
    expect(serializeSecuritySurface(document)).toBe(serializeSecuritySurface(again));
  });
});
