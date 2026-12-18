import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterEach, describe, expect, it } from "vitest";

import type { Analysis } from "@facilis.dev/analyze";

import { PREVIEW_CAPABILITY_MARKER } from "./preview-capability-client.ts";
import { previewPermissionsPolicy } from "./preview-permissions-policy.ts";
import { analyzeProjectRoutes } from "./route-metadata.ts";
import { facilis } from "./vite.ts";
import {
  facilisPreviewCapability,
  PREVIEW_CAPABILITY_PLUGIN_NAME,
} from "./vite-preview-capability.ts";

const FIXTURE = fileURLToPath(
  new URL("../test-fixtures/client-surface-project/", import.meta.url),
).replace(/\/$/, "");

const ALL_DENIED =
  "camera=(), microphone=(), geolocation=(), notifications=(), clipboard-read=(), clipboard-write=()";

type Middleware = (req: unknown, res: unknown, next: () => void) => void;

const tempRoots: string[] = [];
afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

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

function middlewareFor(plugin: ReturnType<typeof facilisPreviewCapability>): Middleware {
  const middlewares: Middleware[] = [];
  const server = {
    middlewares: {
      use: (fn: Middleware) => {
        middlewares.push(fn);
      },
    },
  };
  const hook = plugin.configureServer as unknown as (this: unknown, server: unknown) => void;
  hook.call({}, server);
  const middleware = middlewares[0];
  if (middleware === undefined) throw new Error("the plugin registered no middleware");
  return middleware;
}

describe("preview Permissions-Policy (D-20261206, #310)", () => {
  it("allowlists only declared v1 kinds and denies the rest", () => {
    expect(previewPermissionsPolicy(["camera"])).toBe(
      "camera=(self), microphone=(), geolocation=(), notifications=(), clipboard-read=(), clipboard-write=()",
    );
    expect(previewPermissionsPolicy([])).toBe(ALL_DENIED);
    const withUnknown = previewPermissionsPolicy(["midi", "camera"]);
    expect(withUnknown).toBe(
      "camera=(self), microphone=(), geolocation=(), notifications=(), clipboard-read=(), clipboard-write=()",
    );
  });
});

describe("facilisPreviewCapability", () => {
  it("is serve-only and wired into facilis()", () => {
    const plugin = facilisPreviewCapability(() => undefined);
    expect(plugin.name).toBe(PREVIEW_CAPABILITY_PLUGIN_NAME);
    expect(plugin.apply).toBe("serve");
    const fromFacilis = facilis().find((entry) => entry.name === PREVIEW_CAPABILITY_PLUGIN_NAME);
    expect(fromFacilis?.apply).toBe("serve");
  });

  it("pre-bundles the core browser subpath the runtime imports", () => {
    const plugin = facilisPreviewCapability(() => undefined);
    const hook = plugin.config as unknown as (this: unknown) => {
      optimizeDeps?: { include?: string[] };
    };
    expect(hook.call({})?.optimizeDeps?.include).toContain("@facilis.dev/core/client");
  });

  it("serves the runtime as a virtual module and injects it into the document", () => {
    const plugin = facilisPreviewCapability(() => undefined);
    const resolveId = plugin.resolveId as unknown as (this: unknown, id: string) => string | null;
    const load = plugin.load as unknown as (this: unknown, id: string) => string | null;
    const resolved = resolveId.call({}, "/@id/__x00__virtual:facilis-preview-capability");
    expect(resolved).toBe("\0virtual:facilis-preview-capability");
    expect(resolveId.call({}, "virtual:facilis-preview-capability")).toBe(resolved);
    const source = load.call({}, resolved ?? "");
    expect(source).toContain(PREVIEW_CAPABILITY_MARKER);
    expect(source).toContain('from "@facilis.dev/core/client"');

    const inject = plugin.transformIndexHtml as unknown as (
      this: unknown,
      html: string,
    ) => { html: string; tags: { attrs?: Record<string, string> }[] };
    const result = inject.call({}, "<!doctype html><html><head></head><body></body></html>");
    expect(result.tags[0]?.attrs?.src).toBe("/@id/__x00__virtual:facilis-preview-capability");
  });

  it("answers a document navigation with the declared policy header", () => {
    const analysis = analyzeProjectRoutes(FIXTURE);
    if (analysis === undefined) throw new Error("fixture analysis missing");
    const middleware = middlewareFor(facilisPreviewCapability(() => analysis));
    const headers = new Map<string, string>();
    let nextCalled = false;
    middleware(
      { method: "GET", headers: { accept: "text/html,application/xhtml+xml" } },
      { setHeader: (name: string, value: string) => headers.set(name, value) },
      () => {
        nextCalled = true;
      },
    );
    expect(nextCalled).toBe(true);
    expect(headers.get("Permissions-Policy")).toBe(
      "camera=(self), microphone=(self), geolocation=(), notifications=(), clipboard-read=(), clipboard-write=()",
    );
  });

  it("leaves non-document responses untouched", () => {
    const analysis = analyzeProjectRoutes(FIXTURE) as Analysis | undefined;
    const middleware = middlewareFor(facilisPreviewCapability(() => analysis));
    for (const req of [
      { method: "GET", headers: { accept: "application/json" } },
      { method: "POST", headers: { accept: "text/html" } },
    ]) {
      let set = false;
      let nextCalled = false;
      middleware(
        req,
        {
          setHeader: () => {
            set = true;
          },
        },
        () => {
          nextCalled = true;
        },
      );
      expect(set).toBe(false);
      expect(nextCalled).toBe(true);
    }
  });

  it("fails closed when the project cannot be analyzed", () => {
    const middleware = middlewareFor(facilisPreviewCapability(() => undefined));
    const headers = new Map<string, string>();
    middleware(
      { method: "GET", headers: { accept: "text/html" } },
      { setHeader: (name: string, value: string) => headers.set(name, value) },
      () => {},
    );
    expect(headers.get("Permissions-Policy")).toBe(ALL_DENIED);
  });

  it("a production build contains neither the runtime nor its marker", async () => {
    const root = await mkdtemp(join(tmpdir(), "facilis-preview-capability-"));
    tempRoots.push(root);
    await writeFile(
      join(root, "index.html"),
      '<!doctype html><html><head><title>t</title></head><body><script type="module" src="/main.js"></script></body></html>',
    );
    await writeFile(join(root, "main.js"), "console.log('app');");
    await build({
      root,
      logLevel: "silent",
      plugins: [facilisPreviewCapability(() => undefined)],
      build: { outDir: "dist" },
    });
    const artifact = await distContents(root);
    expect(artifact).not.toContain(PREVIEW_CAPABILITY_MARKER);
    expect(artifact).not.toContain("facilis:client-capability");
  }, 30_000);
});
