import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { describe, expect, it } from "vitest";

import { facilis } from "./index.ts";
import {
  DEV_ALLOWED_HOSTS,
  VITE_CACHE_DIR,
  VITE_DEV_PORT,
  type FacilisVitePresetOptions,
} from "./preset.ts";
import { staticApp } from "./static-app.ts";

/** Every plugin name a Vite plugin slot carries, nested arrays included. */
function pluginNames(value: unknown): string[] {
  if (value === null || value === undefined || value === false) return [];
  if (Array.isArray(value)) return value.flatMap(pluginNames);
  if (typeof value === "object" && "name" in value) {
    return [(value as { name?: string }).name ?? ""];
  }
  return [];
}

function namesOf(config: { plugins?: unknown }): string[] {
  return pluginNames(config.plugins);
}

describe("the preset's framework defaults", () => {
  it("keeps the optimizer cache at the project root", () => {
    // The VM never mirrors node_modules to OPFS, so the default node_modules/.vite would be
    // discarded on every boot and rolldown would re-bundle every dependency.
    expect(facilis().cacheDir).toBe(VITE_CACHE_DIR);
    expect(staticApp().cacheDir).toBe(VITE_CACHE_DIR);
  });

  it("exposes the dev server on the port the sandbox proxies", () => {
    for (const config of [facilis(), staticApp()]) {
      expect(config.server?.port).toBe(VITE_DEV_PORT);
      expect(config.server?.strictPort).toBe(true);
      expect(config.server?.allowedHosts).toEqual([...DEV_ALLOWED_HOSTS]);
    }
  });

  it('aliases "~" to the project root the config is loaded from', () => {
    expect(facilis().resolve?.alias).toMatchObject({ "~": process.cwd() });
  });

  it("lets a project override the defaults and keep its own aliases", () => {
    const options: FacilisVitePresetOptions = {
      config: { server: { port: 4000 }, resolve: { alias: { "@": "/project/src" } } },
    };
    const config = facilis(options);
    expect(config.server?.port).toBe(4000);
    expect(config.server?.strictPort).toBe(true);
    expect(config.resolve?.alias).toMatchObject({
      "~": process.cwd(),
      "@": "/project/src",
    });
  });

  it("composes the project's plugins after the preset's own", () => {
    const config = facilis({ plugins: [{ name: "project-plugin" }] });
    expect(namesOf(config)).toContain("project-plugin");
    expect(namesOf(config).at(-1)).toBe("project-plugin");
  });
});

describe("the preset's composition", () => {
  it("composes exactly one React transform plugin instance", () => {
    // The preset owns @vitejs/plugin-react and no example declares it any more, so a duplicate
    // (two transforms, two configs) is only possible if the preset itself composes two.
    const once = pluginNames(react());
    expect(once.length).toBeGreaterThan(0);
    const composed = namesOf(facilis());
    expect(composed.filter((name) => once.includes(name))).toEqual(once);
    expect(namesOf(staticApp()).filter((name) => once.includes(name))).toEqual(once);
  });

  it("composes exactly one Tailwind layer", () => {
    const once = pluginNames(tailwindcss());
    expect(once.length).toBeGreaterThan(0);
    expect(namesOf(facilis()).filter((name) => once.includes(name))).toEqual(once);
    expect(namesOf(staticApp()).filter((name) => once.includes(name))).toEqual(once);
  });

  it("mounts the framework plugin in the full-stack preset only", () => {
    const fullStack = namesOf(facilis());
    const staticSite = namesOf(staticApp());
    expect(fullStack).toEqual(expect.arrayContaining([...pluginNames(react()), "facilis"]));
    // A static template has no server, db or facilis.config.ts: the preset must not mount Nitro.
    expect(staticSite).not.toContain("facilis");
  });
});
