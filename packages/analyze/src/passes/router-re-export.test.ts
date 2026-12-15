import { describe, expect, it } from "vitest";

import { analyzeProject } from "../analyze.ts";
import { createOxcParser } from "../node.ts";
import { isRouterSpecifier } from "../router-specifiers.ts";

// A project of the post-epic shape: it reaches the router through @facilis.dev/app instead of
// declaring react-router-dom (D-20261213, issue #356). The facts must be identical to the
// bare-package fixture's, or a generated project would lose its screens and route table.
const FILES: Record<string, string> = {
  "src/app.tsx": `
import { Route, Routes } from "@facilis.dev/app";
import { HomePage } from "./pages/home.tsx";
import { AboutPage } from "./pages/about.tsx";
export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/about" element={<AboutPage />} />
    </Routes>
  );
}
`,
  "src/pages/home.tsx": `
import { Link } from "@facilis.dev/app";
export function HomePage() {
  return <Link to="/about">About</Link>;
}
`,
  "src/pages/about.tsx": `
import { Link } from "@facilis.dev/app";
export function AboutPage() {
  return <Link to="/">Home</Link>;
}
`,
};

describe("the router re-export", () => {
  it("classifies both specifiers as the router", () => {
    expect(isRouterSpecifier("react-router-dom")).toBe(true);
    expect(isRouterSpecifier("@facilis.dev/app")).toBe(true);
    expect(isRouterSpecifier("@facilis.dev/frontend")).toBe(false);
  });

  it("reads the route table through @facilis.dev/app", () => {
    const analysis = analyzeProject({
      files: new Map(Object.entries(FILES)),
      parser: createOxcParser(),
    });
    const pages = analysis.graph.nodes.filter((node) => node.kind === "page");
    expect(pages.map((node) => node.id)).toEqual([
      "page:src/pages/about.tsx",
      "page:src/pages/home.tsx",
    ]);
    const home = pages.find((node) => node.id === "page:src/pages/home.tsx");
    expect(home?.data.kind === "page" ? home.data.routePaths : undefined).toEqual(["/"]);
  });

  it("reads explicit page links through @facilis.dev/app", () => {
    const analysis = analyzeProject({
      files: new Map(Object.entries(FILES)),
      parser: createOxcParser(),
    });
    const links = analysis.graph.edges
      .filter((edge) => edge.kind === "page-link")
      .map((edge) => ({ source: edge.source, target: edge.target, label: edge.label }))
      .toSorted((left, right) => left.source.localeCompare(right.source));
    expect(links).toEqual([
      { source: "page:src/pages/about.tsx", target: "page:src/pages/home.tsx", label: "/" },
      { source: "page:src/pages/home.tsx", target: "page:src/pages/about.tsx", label: "/about" },
    ]);
  });
});
