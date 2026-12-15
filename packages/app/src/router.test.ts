import { describe, expect, it } from "vitest";
import * as router from "react-router-dom";

import * as app from "./index.ts";

/** The declarative surface the contract exposes; every entry must be the router's own binding. */
const ROUTER_SURFACE = [
  "BrowserRouter",
  "Link",
  "NavLink",
  "Navigate",
  "Outlet",
  "Route",
  "Routes",
  "StaticRouter",
  "useHref",
  "useLocation",
  "useMatch",
  "useNavigate",
  "useParams",
  "useResolvedPath",
  "useSearchParams",
] as const;

describe("router re-export", () => {
  it("re-exports the router's own bindings, never a wrapper", () => {
    // Identity, not shape: a wrapper would be a second router instance and break context.
    const exported = app as unknown as Record<string, unknown>;
    const source = router as unknown as Record<string, unknown>;
    for (const name of ROUTER_SURFACE) {
      expect(exported[name], name).toBe(source[name]);
    }
  });

  it("does not expose a second routing model", () => {
    const exported = app as unknown as Record<string, unknown>;
    for (const name of ["createBrowserRouter", "RouterProvider", "HydratedRouter"]) {
      expect(exported[name], name).toBeUndefined();
    }
  });

  it("keeps appBasePath its own single implementation", () => {
    expect(typeof app.appBasePath).toBe("function");
  });
});
