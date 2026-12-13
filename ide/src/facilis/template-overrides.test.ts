// The dev local path's one vite.config.ts edit (issue #41, D-196): the anchors here are what
// makes an example refactor fail the suite instead of silently generating a different app.

import { describe, expect, it } from "vitest";
import { exampleProjectFiles } from "./example-template";
import { injectPreserveSymlinks } from "./template-overrides";

describe("injectPreserveSymlinks", () => {
  it("passes preserveSymlinks through the preset's config override", () => {
    // The preset owns the resolve block (D-20261213), so the edit must be an option it merges,
    // never a second resolve block the merger would replace wholesale.
    const source = exampleProjectFiles()["vite.config.ts"];
    const next = injectPreserveSymlinks(source);
    expect(next).toContain("export default facilis({");
    expect(next).toContain("config: { resolve: { preserveSymlinks: true } },");
    expect(next).not.toContain("export default facilis();");
    expect(next).not.toContain("resolve: {\n    alias:");
  });

  it("keeps the call when it is already present", () => {
    const source = exampleProjectFiles()["vite.config.ts"].replace(
      "export default facilis();",
      "export default facilis({\n  config: { resolve: { preserveSymlinks: true } },\n});",
    );
    expect(() => injectPreserveSymlinks(source)).toThrow("anchor missing");
  });

  it("fails closed when the example's preset call is gone", () => {
    expect(() => injectPreserveSymlinks("export default defineConfig({});")).toThrow(
      "anchor missing",
    );
  });
});
