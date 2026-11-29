import { describe, expect, it } from "vitest";

import {
  PREVIEW_BASE_PATH_PATTERN,
  previewBasePath,
  rewritePreviewUrl,
} from "./preview-base-path.ts";

describe("PREVIEW_BASE_PATH_PATTERN", () => {
  it("pins the /preview/<port> rule", () => {
    expect(PREVIEW_BASE_PATH_PATTERN).toBe("^/preview/\\d+(?=/|$)");
  });
});

describe("previewBasePath", () => {
  // The rule the template's appBasePath() already implements: a numeric port only.
  it.each([
    ["/preview/3000", "/preview/3000"],
    ["/preview/3000/", "/preview/3000"],
    ["/preview/3000/todos", "/preview/3000"],
    ["/preview/5173/deep/route?x=1", "/preview/5173"],
    ["/", ""],
    ["/todos", ""],
    ["/previews/3000", ""],
    ["/preview/", ""],
    ["/preview/abc", ""],
    ["/preview/3000extra", ""],
    ["", ""],
  ])("%s -> %s", (pathname, expected) => {
    expect(previewBasePath(pathname)).toBe(expected);
  });
});

describe("rewritePreviewUrl", () => {
  const base = "/preview/3000";
  // One table shared with the injected client's parity test (preview-base-client.test.ts).
  it.each([
    // Root-relative app paths get the base, query and hash included.
    ["/api/todos", "/preview/3000/api/todos"],
    ["/", "/preview/3000/"],
    ["/api/todos?filter=open#list", "/preview/3000/api/todos?filter=open#list"],
    ["/api/todos/42", "/preview/3000/api/todos/42"],
    // Already under a preview base (this tab or another): never double-prefixed.
    ["/preview/3000/api/todos", null],
    ["/preview/3000", null],
    ["/preview/4000/api/todos", null],
    // Framework/dev-internal, or not a path at all.
    ["/__facilis/manifest", null],
    ["/__facilis", null],
    ["/@vite/client", null],
    ["/@id/abc", null],
    ["/@fs/tmp/app.ts", null],
    ["/node_modules/.vite/deps/react.js", null],
    ["//cdn.example.com/api", null],
    ["/\\cdn.example.com/api", null],
    ["https://other.example/api/todos", null],
    ["api/todos", null],
    ["", null],
  ])("%s -> %s", (url, expected) => {
    expect(rewritePreviewUrl(url, base)).toBe(expected);
  });

  it("is inert when the app is not under a preview base", () => {
    expect(rewritePreviewUrl("/api/todos", "")).toBeNull();
  });
});
