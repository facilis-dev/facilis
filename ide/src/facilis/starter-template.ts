// The empty full-stack template (D-168): standard login management and nothing else.
//
// The generated project IS examples/starter-app: a React 19 client with login, registration
// and a signed-in dashboard, the Nitro server routes for that auth surface, and the PGlite
// schema/migrations for the auth tables. The example is inlined as raw text at IDE build
// time, so the template and the example cannot drift; this module adds only the run
// manifest, the shared full-stack wrappers (generated package.json, tsconfig, README) and
// the one VM-only edit the example deliberately does not carry (the in-process Nitro
// runner and the "main" release ref).
//
// It is not the todo app: the example ships no todo page, route, table or job, so a project
// created from it starts from an authenticated shell instead of a demo to delete.

import { PROJECT_LAYOUT } from "@facilis.dev/analyze/layout";
import type { ProjectTemplate } from "../vv/project-manifest";
import { exampleSources } from "./example-sources";
import { FULLSTACK_TSCONFIG_INCLUDE, fullstackPackageJson } from "./fullstack-files";
import { addVmNitro } from "./template-overrides";
import { assembleTemplate } from "./template-files";
import { PROJECT_DOCS } from "./project-docs";
import type { FacilisManifest } from "./template-types";

// Dotfiles are plain `?raw` imports, never a glob pattern: Vite's `import.meta.glob`
// matches no dotfile in a production build, so a ".gitignore" pattern silently ships
// nothing — the scaffold then arrives without its ignore rules and the clean-tree gate
// pauses on the install's own output (#301).
import gitignoreSource from "../../../examples/starter-app/.gitignore?raw";
import envExampleSource from "../../../examples/starter-app/.env.example?raw";

const EXAMPLE_DIR = "examples/starter-app/";

/** The example's dotfiles, keyed by their path in the project. */
const DOTFILES: Readonly<Record<string, string>> = {
  ".gitignore": gitignoreSource,
  ".env.example": envExampleSource,
};

// One pattern per layout tree (D-20261213): the schema tree in full, not a single entry file,
// and the whole locale folder. Vite requires literal glob patterns, so
// template-coverage.test.ts proves the coverage file by file against the layout contract.
const rawSources = import.meta.glob<string>(
  [
    "../../../examples/starter-app/src/**/*.{ts,tsx,css}",
    "!../../../examples/starter-app/src/**/*.test.*",
    "../../../examples/starter-app/server/**/*.ts",
    "!../../../examples/starter-app/server/**/*.test.*",
    "../../../examples/starter-app/db/**/*.ts",
    "!../../../examples/starter-app/db/**/*.test.*",
    "!../../../examples/starter-app/db/**/*.spec.*",
    "../../../examples/starter-app/locales/**/*.json",
    "../../../examples/starter-app/index.html",
    "../../../examples/starter-app/vite.config.ts",
    "../../../examples/starter-app/facilis.config.ts",
    "../../../examples/starter-app/DESIGN.md",
    "../../../examples/starter-app/package.json",
  ],
  { query: "?raw", import: "default", eager: true },
);

export const STARTER_README = `# facilis-app

A Facilis starter app scaffolded by the Facilis IDE: Nitro + PGlite + React with the
standard login surface already wired (login, registration, session, logout) and nothing
else. There is no demo page, table or job to delete — the authenticated dashboard is the
place to start building.

## Documentation

[GUIDE.md](./GUIDE.md) is the build guide: the four project shapes, the vetrina and docs
recipes, and the exact files a step touches. The project docs are
[architecture](./docs/ARCHITECTURE.md), [auth](./docs/AUTH.md) and
[decisions](./docs/DECISIONS.md); [DESIGN.md](./DESIGN.md) is the visual contract the
assistant reads before writing UI.

## Package manager

npm. The @facilis.dev/* packages install from the npm registry, pinned to one
exact published version:

    npm run dev

"npm run dev" expects dependencies to be installed: the IDE's Run installs them for
you, or run "npm install" yourself before it.

The preinstall guard rejects other package managers on purpose: the IDE vendors the
npm it was built and tested against, and keeps it aligned with its Node version.
`;

/** Build the empty full-stack template. */
export function createStarterTemplate(): ProjectTemplate {
  const example = exampleSources(rawSources, EXAMPLE_DIR, DOTFILES);
  const configFile = PROJECT_LAYOUT.config.file;
  const config = example.files[configFile];
  if (config === undefined) {
    throw new Error("template: " + EXAMPLE_DIR + " has no " + configFile);
  }
  // Same run manifest shape as the todo template: one Nitro-owned listener on port 3000
  // (the in-VM runner fronts Vite) and the same config-loader flag the VM needs.
  const manifest: FacilisManifest = {
    id: "facilis-starter",
    name: "Facilis starter",
    entry: PROJECT_LAYOUT.client.appFile,
    hmr: true,
    reload: false,
    install: "npm install",
    port: 3000,
    dev: "npm run dev -- --configLoader native",
    assets: [],
  };
  return assembleTemplate({
    manifest,
    example,
    wrappers: {
      packageJson: fullstackPackageJson,
      readme: STARTER_README,
      tsconfigInclude: FULLSTACK_TSCONFIG_INCLUDE,
      docs: PROJECT_DOCS,
    },
    overrides: { [configFile]: addVmNitro(config, EXAMPLE_DIR) },
  });
}
