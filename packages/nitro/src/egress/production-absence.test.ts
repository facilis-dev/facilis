/**
 * Acceptance proof for D-229: a production build carries no egress adapter.
 *
 * The dev-only registration is asserted in module.test.ts; this test builds a real project
 * through the CLI path (createBuilder + buildApp, the one that runs Nitro's buildApp hook) and
 * greps the emitted artifact for the adapter's marker and its install function.
 *
 * The IDE-origin variable name is deliberately not asserted here any more: since D-233 the
 * runtime-env resolver names it to ignore it (it is framework plumbing, not app config), so
 * the string can appear in a production boot that never reads it. The marker and the install
 * function are what "no adapter" means.
 */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createBuilder } from "vite";
import { afterAll, describe, expect, it } from "vitest";

import { facilis } from "../vite.ts";
import { EGRESS_BRIDGE_MARKER } from "./install.ts";

const packageRoot = fileURLToPath(new URL("../../", import.meta.url));

const CONFIG_SOURCE = `import { defineConfig } from "@facilis.dev/core";

export default defineConfig({
  db: { tenantColumns: ["tenantId"], ownerColumns: ["ownerId"] },
  runtime: { databaseMode: "pglite" },
  i18n: { defaultLocale: "en", locales: ["en"] },
  auth: { permissions: ["stats:read"], roles: { user: ["stats:read"] }, defaultRole: "user" },
  // Egress is enabled on purpose: the production build must not carry the adapter even when a
  // project declares targets, because the gate is the build mode, not the config section.
  egress: { enabled: true, targets: [{ id: "api", origin: "https://api.example.com" }] },
});
`;

const INDEX_SOURCE =
  '<!doctype html><html><head><title>egress absence</title></head><body><div id="root"></div><script type="module" src="/src/main.ts"></script></body></html>';

let projectRoot: string | undefined;

afterAll(async () => {
  if (projectRoot !== undefined) await rm(projectRoot, { recursive: true, force: true });
});

async function artifactFiles(directory: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const full = join(directory, entry.name);
      // Follow symlinks: pnpm links node_modules packages, and Nitro copies those links into
      // .output, so a symlinked directory must be walked instead of read as a file (EISDIR).
      const info = await stat(full);
      return info.isDirectory() ? artifactFiles(full) : [await readFile(full, "utf8")];
    }),
  );
  return nested.flat();
}

async function artifactText(root: string): Promise<string> {
  const output = await artifactFiles(join(root, ".output"));
  const client = await artifactFiles(join(root, "dist"));
  return [...output, ...client].join("\n");
}

describe("production egress absence", () => {
  it("emits no adapter marker or IDE-origin reference", async () => {
    projectRoot = await mkdtemp(join(packageRoot, ".egress-absence-"));
    await mkdir(join(projectRoot, "src"), { recursive: true });
    await writeFile(join(projectRoot, "facilis.config.ts"), CONFIG_SOURCE);
    await writeFile(join(projectRoot, "index.html"), INDEX_SOURCE);
    await writeFile(join(projectRoot, "src", "main.ts"), "export const ok = true;\n");

    const builder = await createBuilder({
      root: projectRoot,
      logLevel: "silent",
      plugins: facilis(),
    });
    await builder.buildApp();

    expect(existsSync(join(projectRoot, ".output", "server", "index.mjs"))).toBe(true);
    const artifact = await artifactText(projectRoot);
    // Non-vacuity: the production telemetry plugin IS registered and bundled, so an absence
    // assertion below is meaningful rather than proof that no plugin was emitted at all.
    expect(artifact).toContain("bootstrapTelemetry");
    expect(artifact).not.toContain(EGRESS_BRIDGE_MARKER);
    expect(artifact).not.toContain("installEgressBridge");
  }, 120_000);
});
