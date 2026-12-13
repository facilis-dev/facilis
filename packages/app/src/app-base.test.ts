import { afterEach, describe, expect, it } from "vitest";

import { appBasePath } from "./app-base.ts";

describe("appBasePath", () => {
  it.each([
    ["/preview/3000", "/preview/3000"],
    ["/preview/3000/", "/preview/3000"],
    ["/preview/3000/todos", "/preview/3000"],
    ["/preview/5173/deep/route?x=1", "/preview/5173"],
    ["/", ""],
    ["/login", ""],
    ["/previews/3000", ""],
    ["/preview/", ""],
    ["/preview/abc", ""],
    ["/preview/3000extra", ""],
    ["", ""],
  ])("%s -> %s", (pathname, expected) => {
    expect(appBasePath(pathname)).toBe(expected);
  });

  it("reads the current pathname when no argument is given", () => {
    const original = globalThis.location;
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      value: { pathname: "/preview/4173/showcase" },
    });
    try {
      expect(appBasePath()).toBe("/preview/4173");
    } finally {
      if (original === undefined) delete (globalThis as { location?: unknown }).location;
      else Object.defineProperty(globalThis, "location", { configurable: true, value: original });
    }
  });
});

describe("appBasePath without a DOM", () => {
  afterEach(() => {
    if (Object.hasOwn(globalThis, "location")) delete (globalThis as { location?: unknown }).location;
  });

  it("falls back to the root when globalThis.location is absent", () => {
    // The prerender pass renders in Node; a missing location must mean "deployed at /", not
    // a throw.
    Object.defineProperty(globalThis, "location", { configurable: true, value: undefined });
    expect(appBasePath()).toBe("");
  });
});
