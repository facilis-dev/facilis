import { readdir, readFile, rm, writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, createServer } from "vite";
import { afterEach, describe, expect, it } from "vitest";

import { PREVIEW_BASE_MARKER } from "./preview-base-client.ts";
import { facilis } from "./vite.ts";
import {
  PREVIEW_BASE_PLUGIN_NAME,
  facilisPreviewBase,
  previewBaseRewriteEnabled,
} from "./vite-preview-base.ts";

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "facilis-preview-base-"));
  tempRoots.push(root);
  await writeFile(
    join(root, "index.html"),
    '<!doctype html><html><head><title>t</title></head><body><script type="module" src="/main.js"></script></body></html>',
  );
  await writeFile(join(root, "main.js"), "console.log('app');");
  return root;
}

async function distContents(root: string): Promise<string> {
  const files: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else files.push(await readFile(full, "utf8"));
    }
  };
  await walk(join(root, "dist"));
  return files.join("\n");
}

describe("facilisPreviewBase gating", () => {
  it("is serve-only and wired into facilis()", () => {
    const plugin = facilisPreviewBase();
    expect(plugin.name).toBe(PREVIEW_BASE_PLUGIN_NAME);
    expect(plugin.apply).toBe("serve");
    const fromFacilis = facilis().find((entry) => entry.name === PREVIEW_BASE_PLUGIN_NAME);
    expect(fromFacilis?.apply).toBe("serve");
  });

  it("a production build contains no base-path client (grepped artifact)", async () => {
    const root = await fixture();
    await build({
      root,
      logLevel: "silent",
      plugins: [facilisPreviewBase()],
      build: { outDir: "dist" },
    });
    const artifact = await distContents(root);
    expect(artifact).not.toContain(PREVIEW_BASE_MARKER);
  }, 30_000);

  it("serve mode injects the client into index.html", async () => {
    const root = await fixture();
    const server = await createServer({
      root,
      logLevel: "silent",
      plugins: [facilisPreviewBase()],
      server: { middlewareMode: true },
    });
    try {
      const html = await server.transformIndexHtml(
        "/index.html",
        await readFile(join(root, "index.html"), "utf8"),
      );
      expect(html).toContain(PREVIEW_BASE_MARKER);
      expect(html).toContain("/preview/");
    } finally {
      await server.close();
    }
  }, 30_000);

  it("FACILIS_PREVIEW_BASE=0 removes the injection without touching project code", async () => {
    expect(previewBaseRewriteEnabled({})).toBe(true);
    expect(previewBaseRewriteEnabled({ FACILIS_PREVIEW_BASE: "0" })).toBe(false);
    const root = await fixture();
    const server = await createServer({
      root,
      logLevel: "silent",
      plugins: [facilisPreviewBase({ FACILIS_PREVIEW_BASE: "0" })],
      server: { middlewareMode: true },
    });
    try {
      const html = await server.transformIndexHtml(
        "/index.html",
        await readFile(join(root, "index.html"), "utf8"),
      );
      expect(html).not.toContain(PREVIEW_BASE_MARKER);
    } finally {
      await server.close();
    }
  }, 30_000);
});
