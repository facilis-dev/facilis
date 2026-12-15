// The wrappers of the full-stack template (Nitro + PGlite + React): the generated
// package.json, its tsconfig include and its README.
//
// The @facilis.dev/* framework packages install from the public npm registry at each
// package's own released version (frameworkPackageMinimums, D-166/D-198). They are ordinary published
// dependencies, not file: tarballs: the generated project keeps working once it leaves the
// IDE, and there is nothing binary to ship beside the sources. The v1 UI kit was removed
// (D-096): template v2 copies its primitives into src/components/ui.
//
// Everything else the project contains comes from examples/todo-app (example-template.ts);
// this file only writes what cannot: the npm wrapper package.json and the standalone README.

import { PROJECT_LAYOUT, directoryName } from "@facilis.dev/analyze/layout";
import { frameworkPackageMinimums, tailwindVersion } from "@/deploy/current";
import { examplePackageJson } from "./example-template";
import { localPackageSpec, localPackagesEnabled } from "./local-packages";
import { publishedFrameworkPin } from "./package-minimums";
import { PROJECT_PACKAGE_MANAGER, VM_OVERRIDES, vmDevDependencies } from "./template-files";

type ExamplePackage = {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

/** Paths the full-stack project typechecks: the client, the server, the schema and its configs. */
export const FULLSTACK_TSCONFIG_INCLUDE = [
  directoryName(PROJECT_LAYOUT.client.tree),
  directoryName(PROJECT_LAYOUT.server.root),
  directoryName(PROJECT_LAYOUT.schema.tree),
  PROJECT_LAYOUT.config.vite,
  PROJECT_LAYOUT.config.file,
] as const;

export const FULLSTACK_README = `# facilis-app

A Facilis starter app scaffolded by the Facilis IDE and running in its browser VM.

It is the generated-project reference: auth + todos pages built on Tailwind CSS v4 and
Base UI, with shadcn-style components copied into src/components/ui, plus the API, schema
and i18n catalogues from examples/todo-app. There is no UI kit package: the components live
in the project.

## Documentation

[GUIDE.md](./GUIDE.md) is the build guide: the four project shapes, the vetrina and docs
recipes, and the exact files a step touches. The project docs are
[architecture](./docs/ARCHITECTURE.md), [auth](./docs/AUTH.md) and
[decisions](./docs/DECISIONS.md); [DESIGN.md](./DESIGN.md) is the visual contract the
assistant reads before writing UI.

## Accounts

In development a registration is verified automatically: no email is sent, no link is needed and
no manual step is involved, so a local run (and the assistant) can log in straight after
registering. A production deploy sets FACILIS_EMAIL_WEBHOOK_URL, or every new account stays
unverified (D-156).

## Package manager

npm. The @facilis.dev/* packages install from the npm registry, each pinned to
its own exact published version:

    npm run dev

"npm run dev" expects dependencies to be installed: the IDE's Run installs them for
you, or run "npm install" yourself before it.

The preinstall guard rejects other package managers on purpose: the IDE vendors the
npm it was built and tested against, and keeps it aligned with its Node version.
`;

/**
 * The full-stack project's package.json, from the example's dependency versions.
 *
 * @param exampleSource the example's package.json; defaults to examples/todo-app's.
 */
export function fullstackPackageJson(
  exampleSource: string = examplePackageJson(),
  local: boolean = localPackagesEnabled,
): string {
  const example = JSON.parse(exampleSource) as ExamplePackage;
  const dependencies: Record<string, string> = {};
  for (const [name, spec] of Object.entries(example.dependencies)) {
    // Release path: exact, never a range — each package pins its own committed version
    // (D-166/D-198). Dev local path (issue #41, D-196): a file: spec naming the copy the
    // create pipeline writes into vendor/facilis/, so npm installs the workspace package
    // without a registry. `local` defaults to the compiled build flag.
    dependencies[name] = name.startsWith("@facilis.dev/")
      ? local
        ? localPackageSpec(name)
        : publishedFrameworkPin(name, frameworkPackageMinimums)
      : spec;
  }
  // Nitro 3.0.260903-beta imports a dozen packages it lists only in its devDependencies —
  // but it also vendors pruned copies of them under dist/node_modules, so the runtime's
  // missing-target fallback (fork PR #19, D-024) loads their ESM builds and the project no
  // longer declares them. These three it does not vendor: picomatch is __require'd by
  // nitro's builder at run time, @vercel/queue only by the Vercel Queues preset, and
  // rolldown is the bundler Vite 8 runs in the VM.
  const extras: Record<string, string> = {
    picomatch: "^4.0.3",
    "@vercel/queue": "^0.5.1",
    rolldown: "1.2.15",
  };
  for (const [name, spec] of Object.entries(extras)) {
    if (dependencies[name] === undefined) dependencies[name] = spec;
  }
  const devDependencies: Record<string, string> = {
    // The IDE feeds installed @types/*.d.ts files to Monaco's TypeScript service, so a
    // project without these reports TS2307 "Cannot find module 'react'" on src/app.tsx.
    "@types/react": example.devDependencies["@types/react"] ?? "19.3.0",
    "@types/react-dom": example.devDependencies["@types/react-dom"] ?? "19.3.0",
    // Tailwind CSS v4 is the v2 template's styling layer, and its toolchain is a VM-only
    // addition that must not leak into the example: the oxide wasm32 binding is added by
    // vmDevDependencies for exactly that reason (D-090, D-20261213 §6).
    ...vmDevDependencies(tailwindVersion),
    vite: example.devDependencies["vite"] ?? "8.3.5",
    // Framework build dependencies: the project's vite.config.ts imports @facilis.dev/vite,
    // and the example declares it as a devDependency — copying only `dependencies` below
    // would silently drop the preset from the generated manifest. Each package pins its own
    // committed version (D-166/D-198); the dev local path vendors it instead (D-196).
    ...Object.fromEntries(
      Object.keys(example.devDependencies)
        .filter((name) => name.startsWith("@facilis.dev/"))
        .map((name) => [
          name,
          local ? localPackageSpec(name) : publishedFrameworkPin(name, frameworkPackageMinimums),
        ]),
    ),
  };
  return (
    JSON.stringify(
      {
        name: "facilis-app",
        private: true,
        version: "0.0.0",
        type: "module",
        // Kept in lockstep with the vendored npm (scripts/dev/vendor-assets.sh):
        // it is the version the VM actually runs, and the one Node 24 is paired
        // with. See D-032.
        packageManager: PROJECT_PACKAGE_MANAGER,
        scripts: {
          dev: "vite",
          build: "vite build",
          preview: "vite preview",
          preinstall: "node scripts/check-pm.mjs",
          // Dev local path (issue #41, D-196): copy the framework file: symlinks into real
          // node_modules dirs after install, so the project deletes like a registry install.
          ...(local ? { postinstall: "node scripts/local-packages.mjs" } : {}),
        },
        dependencies,
        devDependencies,
        // The @facilis.dev packages need no override: they are published dependencies at
        // exact versions, so npm resolves their interdeps from the registry like any
        // other package.
        overrides: VM_OVERRIDES,
      },
      null,
      2,
    ) + "\n"
  );
}
