// The guard for D-20261213 §8: an example's package.json is copied into every generated
// project, so a new third-party entry there ships to users instead of failing review. The
// allowlist lives in example-dependency-surface.ts; this suite reads the four examples, the
// four generated manifests and every example source, so both directions are covered —
// "declared but not allowed" and "installed transitively but imported directly", which breaks
// pnpm's isolated layout even when the manifest looks clean.
//
// Behaviour is exercised on synthetic input too: the red-green probe in the PR adds a real
// dependency to an example, but the rules must fail for the right reason without that edit.

import { describe, expect, it } from "vitest";
import decisionSource from "../../../docs/decisions/D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface.md?raw";
import { createDocsTemplate } from "./docs-template";
import {
  bareImports,
  barePackageName,
  declaredEntries,
  EXAMPLE_DEPENDENCY_DECISION,
  EXAMPLE_DEPENDENCY_EXCEPTIONS,
  FRAMEWORK_SCOPE,
  importViolations,
  surfaceViolations,
} from "./example-dependency-surface";
import { createFacilisTemplate } from "./facilis-template";
import { createShowcaseTemplate } from "./showcase-template";
import { createStarterTemplate } from "./starter-template";

type PackageJson = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

// The same eager ?raw globs the templates use, widened to every example: a fifth example is
// guarded the day it appears instead of the day someone remembers to add it here.
const EXAMPLE_PACKAGE_JSON = import.meta.glob<string>("../../../examples/*/package.json", {
  query: "?raw",
  import: "default",
  eager: true,
});

const EXAMPLE_SOURCES = import.meta.glob<string>(
  [
    "../../../examples/*/src/**/*.{ts,tsx}",
    "../../../examples/*/server/**/*.ts",
    "../../../examples/*/db/**/*.ts",
    "../../../examples/*/*.ts",
  ],
  { query: "?raw", import: "default", eager: true },
);

const EXAMPLE_PATH = /examples\/([^/]+)\/(.+)$/;

function splitExamplePath(key: string): { example: string; path: string } {
  const match = EXAMPLE_PATH.exec(key);
  if (match === null) throw new Error("unexpected example path: " + key);
  return { example: match[1], path: match[2] };
}

const EXAMPLES = new Map<string, PackageJson>();
for (const [key, source] of Object.entries(EXAMPLE_PACKAGE_JSON)) {
  EXAMPLES.set(splitExamplePath(key).example, JSON.parse(source) as PackageJson);
}

const SOURCES = new Map<string, Record<string, string>>();
for (const [key, source] of Object.entries(EXAMPLE_SOURCES)) {
  const { example, path } = splitExamplePath(key);
  const files = SOURCES.get(example) ?? {};
  files[path] = source;
  SOURCES.set(example, files);
}

const EXAMPLE_IDS = [...EXAMPLES.keys()].toSorted();

function manifestOf(example: string): PackageJson {
  const manifest = EXAMPLES.get(example);
  if (manifest === undefined) throw new Error("no package.json for example " + example);
  return manifest;
}

function sourcesOf(example: string): Record<string, string> {
  const sources = SOURCES.get(example);
  if (sources === undefined) throw new Error("no sources for example " + example);
  return sources;
}

const TEMPLATES = [
  ["todo-app", "full-stack", createFacilisTemplate().files],
  ["starter-app", "full-stack", createStarterTemplate().files],
  ["showcase-app", "static", createShowcaseTemplate().files],
  ["docs-app", "static", createDocsTemplate().files],
] as const;

describe("example dependency surface (D-20261213)", () => {
  it("covers the four examples, their sources and both manifest shapes", () => {
    expect(EXAMPLE_IDS).toEqual(["docs-app", "showcase-app", "starter-app", "todo-app"]);
    for (const example of EXAMPLE_IDS) {
      expect(Object.keys(sourcesOf(example)).length).toBeGreaterThan(0);
    }
    expect(TEMPLATES.filter(([, shape]) => shape === "full-stack")).toHaveLength(2);
    expect(TEMPLATES.filter(([, shape]) => shape === "static")).toHaveLength(2);
  });

  it.each(EXAMPLE_IDS)("%s declares only the install surface", (example) => {
    expect(surfaceViolations(example, declaredEntries(manifestOf(example)))).toEqual([]);
  });

  it.each(EXAMPLE_IDS)("%s imports only the install surface", (example) => {
    expect(importViolations(example, sourcesOf(example))).toEqual([]);
  });

  it.each(TEMPLATES)(
    "the %s %s manifest ships only the install surface",
    (example, _shape, files) => {
      const manifest = JSON.parse(files["package.json"]) as PackageJson;
      expect(surfaceViolations(example, declaredEntries(manifest), true)).toEqual([]);
    },
  );

  it("reads the exceptions off the decision that grants them", () => {
    expect(
      EXAMPLE_DEPENDENCY_DECISION.endsWith(
        "D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface.md",
      ),
    ).toBe(true);
    for (const exception of EXAMPLE_DEPENDENCY_EXCEPTIONS) {
      // An allowlist entry without a decision is the rot this guard exists to prevent.
      expect(decisionSource).toContain("`" + exception.name + "`");
      expect(exception.retires.length).toBeGreaterThan(0);
    }
  });
});

describe("example dependency surface rules", () => {
  it("fails an unapproved dependency with its name and the decision", () => {
    const [message, ...rest] = surfaceViolations("todo-app", [
      { name: "lodash-es", where: "dependencies" },
    ]);
    expect(rest).toEqual([]);
    expect(message).toContain("lodash-es");
    expect(message).toContain(EXAMPLE_DEPENDENCY_DECISION);
    expect(message).toContain("§1");
  });

  it("fails an unapproved bare import with the file and the specifier", () => {
    const [message, ...rest] = importViolations("todo-app", {
      "src/app.tsx": 'import { z } from "zod";\n',
    });
    expect(rest).toEqual([]);
    expect(message).toContain("todo-app/src/app.tsx");
    expect(message).toContain('"zod"');
    expect(message).toContain(EXAMPLE_DEPENDENCY_DECISION);
  });

  it("accepts a new @facilis.dev package and subpath without editing the allowlist", () => {
    expect(
      surfaceViolations("todo-app", [
        { name: FRAMEWORK_SCOPE + "brand-new", where: "dependencies" },
      ]),
    ).toEqual([]);
    expect(
      importViolations("todo-app", {
        "src/x.ts": 'import { y } from "' + FRAMEWORK_SCOPE + 'brand-new/sub";\n',
      }),
    ).toEqual([]);
  });

  it("scopes the docs Markdown exception to docs-app", () => {
    expect(surfaceViolations("docs-app", [{ name: "marked", where: "dependencies" }])).toEqual([]);
    const [message, ...rest] = surfaceViolations("showcase-app", [
      { name: "marked", where: "dependencies" },
    ]);
    expect(rest).toEqual([]);
    expect(message).toContain("docs-app-only");
    expect(message).toContain(EXAMPLE_DEPENDENCY_DECISION);
  });

  it("keeps an IDE-injected entry out of an example", () => {
    expect(
      surfaceViolations("todo-app", [{ name: "picomatch", where: "dependencies" }], true),
    ).toEqual([]);
    const [message, ...rest] = surfaceViolations("todo-app", [
      { name: "picomatch", where: "dependencies" },
    ]);
    expect(rest).toEqual([]);
    expect(message).toContain("generated manifest");
  });

  it("reads every import form but not comments or import.meta", () => {
    const source = [
      'import { a } from "one";',
      'export { b } from "two";',
      'export * from "three";',
      'const c = await import("four");',
      'const d = require("five");',
      'import "./relative.css";',
      '// import { x } from "commented";',
      '/* export { y } from "commented-two"; */',
      'const e = import.meta.glob("./globbed.ts");',
      'const todo = "someone else\'s todo";',
    ].join("\n");
    expect(bareImports(source)).toEqual(["one", "two", "three", "four", "five"]);
  });

  it("strips a subpath to its package name and skips non-packages", () => {
    expect(barePackageName("react/jsx-runtime")).toBe("react");
    expect(barePackageName("@facilis.dev/core/zod")).toBe("@facilis.dev/core");
    expect(barePackageName("node:fs")).toBeNull();
    expect(barePackageName("~/db/schema")).toBeNull();
    expect(barePackageName("@/foo")).toBeNull();
    expect(barePackageName("./x")).toBeNull();
  });
});
