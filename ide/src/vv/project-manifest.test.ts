// The manifest env seam (D-229): the IDE origin must reach the project's dev-server
// process, or the dev-only egress bridge cannot rewrite a declared call to it.
import { afterEach, describe, expect, it } from "vitest";
import { EGRESS_ORIGIN_ENV } from "@facilis.dev/core/egress-origin";
import { withIdeOrigin, type ProjectManifest } from "./project-manifest";

const MANIFEST: ProjectManifest = {
  id: "test-template",
  name: "test-app",
  port: 5173,
  entry: "index.html",
  install: "npm install",
  dev: "npm run dev",
  hmr: true,
  reload: false,
};

/** Vitest runs in Node, so the helper's window has to be installed by hand. */
const ORIGINAL_WINDOW = Object.getOwnPropertyDescriptor(globalThis, "window");

function setWindowOrigin(origin: string | null): void {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: origin === null ? undefined : { location: { origin } },
  });
}

afterEach(() => {
  if (ORIGINAL_WINDOW === undefined) Reflect.deleteProperty(globalThis, "window");
  else Object.defineProperty(globalThis, "window", ORIGINAL_WINDOW);
});

describe("withIdeOrigin", () => {
  it("adds FACILIS_IDE_ORIGIN from the window origin", () => {
    setWindowOrigin("https://studio.acme.example");
    const manifest = withIdeOrigin(MANIFEST);
    expect(manifest.env).toEqual({ [EGRESS_ORIGIN_ENV]: "https://studio.acme.example" });
    expect(manifest).not.toBe(MANIFEST);
  });

  it("overrides a template-declared IDE origin and keeps the other env keys", () => {
    setWindowOrigin("https://studio.acme.example");
    const template: ProjectManifest = {
      ...MANIFEST,
      env: { [EGRESS_ORIGIN_ENV]: "https://template.example", NUXT_TELEMETRY_DISABLED: "1" },
    };
    expect(withIdeOrigin(template).env).toEqual({
      [EGRESS_ORIGIN_ENV]: "https://studio.acme.example",
      NUXT_TELEMETRY_DISABLED: "1",
    });
  });

  it("returns the same manifest when there is no window origin", () => {
    setWindowOrigin(null);
    expect(withIdeOrigin(MANIFEST)).toBe(MANIFEST);
    setWindowOrigin("null");
    expect(withIdeOrigin(MANIFEST)).toBe(MANIFEST);
  });

  it("never mutates the input manifest", () => {
    setWindowOrigin("https://studio.acme.example");
    const template: ProjectManifest = {
      ...MANIFEST,
      env: { NUXT_TELEMETRY_DISABLED: "1" },
    };
    withIdeOrigin(template);
    expect(template).toEqual({ ...MANIFEST, env: { NUXT_TELEMETRY_DISABLED: "1" } });
  });
});
