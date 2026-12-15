// The wrappers of a static template (frontend only): the generated package.json, its
// tsconfig include and its README (D-168).
//
// A static example ships no backend, so this manifest is not rebuilt from the full-stack
// shape: the example's dependency versions are kept, each @facilis.dev/* entry pinned to the
// package's own released version (D-166/D-198), and only the VM constraints are added — the
// npm the IDE vendors with its preinstall guard, the wasm32 bindings Vite 8 and Tailwind v4
// need where process.arch is "wasm32" (DEV.md 6.1). Test tooling stays out: the generated
// project is a site, not a workspace member.

import { PROJECT_LAYOUT, directoryName } from "@facilis.dev/analyze/layout";
import { frameworkPackageMinimums, tailwindVersion } from "@/deploy/current";
import { publishedFrameworkPin } from "./package-minimums";
import { localPackageSpec, localPackagesEnabled } from "./local-packages";
import { PROJECT_PACKAGE_MANAGER, VM_OVERRIDES, vmDevDependencies } from "./template-files";

type StaticPackage = {
  version?: string;
  engines?: Record<string, string>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

/** Paths a static project typechecks: the client and its Vite config. */
export const STATIC_TSCONFIG_INCLUDE = [
  directoryName(PROJECT_LAYOUT.client.tree),
  PROJECT_LAYOUT.config.vite,
] as const;

/** Dev dependencies that belong to the example's own workspace setup, not the project. */
const EXAMPLE_ONLY_DEV_DEPENDENCIES = new Set(["typescript", "vitest"]);

export const SHOWCASE_README = `# facilis-app

A static site scaffolded by the Facilis IDE: React 19 + Vite 8 + Tailwind CSS v4,
frontend only. There is no server, no database and no facilis.config.ts — the project is
a plain Vite app, so "npm run dev" is the whole runtime.

## Documentation

[GUIDE.md](./GUIDE.md) is the build guide: the vetrina recipe, the docs-site recipe and how
to grow this project into another shape, with the files each step touches.
[DESIGN.md](./DESIGN.md) is the visual contract the assistant reads before writing UI.

## Package manager

npm, the one the IDE vendors and keeps aligned with its Node version:

    npm run dev

"npm run dev" expects dependencies to be installed: the IDE's Run installs them for
you, or run "npm install" yourself before it.

The preinstall guard rejects other package managers on purpose.
`;

export const DOCS_README = `# facilis-app

A documentation site scaffolded by the Facilis IDE: React 19 + Vite + Tailwind CSS v4,
frontend only. There is no server, no database and no facilis.config.ts — the project is
a plain Vite app, so "npm run dev" is the whole runtime.

## Content

Pages live under src/content/docs/ as Markdown (.md) and MDX (.mdx) files: the route, the
sidebar, the pager and the per-page table of contents derive from the file tree.

[GUIDE.md](./GUIDE.md) is the build guide: the docs-site recipe, the prerender allowlist and
how to grow this project into another shape, with the files each step touches.
[DESIGN.md](./DESIGN.md) is the visual contract the assistant reads before writing UI.

## Package manager

npm, the one the IDE vendors and keeps aligned with its Node version:

    npm run dev

"npm run dev" expects dependencies to be installed: the IDE's Run installs them for
you, or run "npm install" yourself before it.

The preinstall guard rejects other package managers on purpose.
`;

/**
 * The static project's package.json, from the example's own one.
 *
 * @param exampleSource the example's package.json; the source of every dependency version.
 */
export function staticPackageJson(
  exampleSource: string,
  local: boolean = localPackagesEnabled,
): string {
  const example = JSON.parse(exampleSource) as StaticPackage;
  const dependencies: Record<string, string> = {};
  for (const [name, spec] of Object.entries(example.dependencies ?? {})) {
    // A static template has no framework RUNTIME packages; keep the same rule the full-stack
    // template uses for any that appear — each package's own exact version (D-166/D-198),
    // or a file: spec for the dev local path (issue #41, D-196) — never a workspace spec.
    dependencies[name] = name.startsWith("@facilis.dev/")
      ? local
        ? localPackageSpec(name)
        : publishedFrameworkPin(name, frameworkPackageMinimums)
      : spec;
  }
  const devDependencies: Record<string, string> = {};
  for (const [name, spec] of Object.entries(example.devDependencies ?? {})) {
    if (EXAMPLE_ONLY_DEV_DEPENDENCIES.has(name) || spec === "catalog:") continue;
    // The static template's framework devDependencies are build-time only: the Vite preset and
    // the prerender pass it composes (D-202/D-168, D-20261213). Pin them like a runtime dep —
    // each package's own exact version (D-166/D-198) or the dev local path (D-196) — never a
    // workspace spec; the runtime stays framework-free.
    devDependencies[name] = name.startsWith("@facilis.dev/")
      ? local
        ? localPackageSpec(name)
        : publishedFrameworkPin(name, frameworkPackageMinimums)
      : spec;
  }
  const scripts: Record<string, string> = {};
  for (const name of ["dev", "build", "preview"] as const) {
    const script = example.scripts?.[name];
    if (script !== undefined) scripts[name] = script;
  }
  return (
    JSON.stringify(
      {
        name: "facilis-app",
        private: true,
        version: example.version ?? "0.0.0",
        type: "module",
        packageManager: PROJECT_PACKAGE_MANAGER,
        scripts: { ...scripts, preinstall: "node scripts/check-pm.mjs" },
        dependencies,
        devDependencies: {
          ...devDependencies,
          // The engine comes through @facilis.dev/frontend's stylesheet, so the oxide pin
          // reads the framework manifests, never the example's own devDependencies
          // (D-20261213 §6).
          ...vmDevDependencies(tailwindVersion),
        },
        overrides: VM_OVERRIDES,
        ...(example.engines === undefined ? {} : { engines: example.engines }),
      },
      null,
      2,
    ) + "\n"
  );
}
