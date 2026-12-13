// The IDE-owned files every generated project gets, plus the assembly of a template from
// its example sources (D-062, D-168).
//
// A template ships sources it takes verbatim from an example (example-sources.ts) and this
// module adds only what the IDE can write: the admission marker, the generated
// package.json, the standalone tsconfig, the npm wrapper (.npmrc + scripts/check-pm.mjs)
// and the README. A full-stack template passes the fullstack wrappers, a static one its
// own — nothing in this module knows which template it is assembling.

import { renderProjectNpmrc } from "@/deploy/artifacts";
import { deployment, environmentVersion } from "@/deploy/current";
import type { ResolvedDeployment } from "@/deploy/types";
import { APP_MANIFEST_FILE, renderAppManifest } from "./app-manifest";
import { GUIDE_MD, GUIDE_PATH } from "./project-guide";
import { LOCAL_PACKAGES_POSTINSTALL, localPackagesEnabled } from "./local-packages";
import type { ExampleSources, FacilisManifest } from "./template-types";
import type { ProjectTemplate } from "../vv/project-manifest";

/**
 * The npm the IDE vendors (scripts/dev/vendor-assets.sh): the version the VM runs and the
 * one this project was tested with (D-032).
 */
export const PROJECT_PACKAGE_MANAGER = "npm@12.2.1";

/** The wasm32 rolldown binding Vite 8 needs where process.arch is "wasm32" (DEV.md 6.1). */
export const ROLLDOWN_WASM_BINDING = "~1.2.0";

/** The verified interim pins Vite 8's wasi binding needs in the VM (DEV.md 6.1). */
export const VM_OVERRIDES: Readonly<Record<string, string>> = {
  "@emnapi/core": "2.0.0-beta.2",
  "@emnapi/runtime": "2.0.0-beta.2",
};

/**
 * Dev dependencies every generated project needs in the VM, whatever its template.
 *
 * @tailwindcss/oxide-wasm32-wasi is the Tailwind engine's wasm32 binding: the VM reports
 * process.arch "wasm32", so it resolves there, while on the host it is EBADPLATFORM and
 * must not leak into the example's own install. The version is the one the framework
 * manifests agree on (tailwindVersion, D-20261213 §6), so the engine and its binding stay in
 * lockstep even though the generated project no longer declares the engine itself.
 */
export function vmDevDependencies(tailwindcss: string): Record<string, string> {
  if (tailwindcss === "") {
    // A build without the compiled define would ship a project with an unpinned binding.
    throw new Error("the Tailwind version was not compiled into this build");
  }
  return {
    "@rolldown/binding-wasm32-wasi": ROLLDOWN_WASM_BINDING,
    "@tailwindcss/oxide-wasm32-wasi": tailwindcss,
  };
}

const checkPm = `// Runs as the project preinstall hook: the project must be installed with npm.
// The IDE vendors exactly one package manager and keeps it aligned with the VM's
// Node (D-032); any other one on PATH would build a tree nothing here was tested
// with, and the @facilis.dev packages assume the flat layout npm produces.
const agent = process.env.npm_config_user_agent ?? "";
if (!agent.startsWith("npm/")) {
  console.error("Use npm in this project — it is the package manager this project ships with.");
  console.error("  npm install   (then: npm run dev)");
  process.exit(1);
}
`;

/** The standalone tsconfig a generated project gets (no extends: the repo base is not shipped). */
export function renderTsconfig(include: readonly string[]): string {
  return (
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2023",
          lib: ["ES2023", "DOM", "DOM.Iterable"],
          module: "ESNext",
          moduleResolution: "Bundler",
          jsx: "react-jsx",
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          allowImportingTsExtensions: true,
          resolveJsonModule: true,
          esModuleInterop: true,
          allowSyntheticDefaultImports: true,
          types: ["vite/client"],
          paths: { "~/*": ["./*"] },
        },
        include,
      },
      null,
      2,
    ) + "\n"
  );
}

/** What each template owns of the IDE-written tree. */
export interface TemplateWrappers {
  /** Build the generated package.json from the example's. */
  packageJson: (examplePackageJson: string) => string;
  /** README body for the generated project. */
  readme: string;
  /** tsconfig `include` for the generated project. */
  tsconfigInclude: readonly string[];
  /** The project docs this template ships (full-stack only); a static project ships none. */
  docs?: Readonly<Record<string, string>>;
}

/** The concrete IDE-owned file bodies for one generated project. */
export interface ProjectFileBodies {
  packageJson: string;
  readme: string;
  tsconfigInclude: readonly string[];
  /** The project docs this template ships; absent for a static project. */
  docs?: Readonly<Record<string, string>>;
}

/** A template assembly: its manifest, its example sources and the wrappers the IDE owns. */
export interface TemplateAssembly {
  manifest: FacilisManifest;
  example: ExampleSources;
  wrappers: TemplateWrappers;
  /** Files that replace example paths the IDE owns (the todo template's smoke hooks). */
  overrides?: Record<string, string>;
}

/** The .npmrc block the dev local path appends (issue #41, D-196); empty in a release build. */
export const LOCAL_PACKAGES_NPMRC =
  "; Dev local packages: copy file: directory deps into node_modules instead of symlinking,\n" +
  "; so the in-VM Vite resolves them under node_modules like registry deps (D-196).\n" +
  "install-links=true\n";

/**
 * The generated project, from the template plus what only the IDE can write.
 *
 * `d` is the deployment profile because the npm wrapper carries the deployment's package
 * policy: the IDE runs the same sources for every profile, so the generated `.npmrc` (not
 * the IDE build) is where a managed project learns which registry it may reach.
 */
export function projectFileTemplates(
  d: ResolvedDeployment,
  version: string,
  files: ProjectFileBodies,
  local: boolean = localPackagesEnabled,
): Record<string, string> {
  return {
    [APP_MANIFEST_FILE]: renderAppManifest(version),
    "package.json": files.packageJson,
    "tsconfig.json": renderTsconfig(files.tsconfigInclude),
    // npm flags that matter inside the VM: audit and update-notifier are registry
    // calls nobody asked for in this container, progress is what the IDE mirrors into
    // the browser. Everything else is npm's default — a flat (hoisted) node_modules,
    // which is what the bundled Nitro dist's undeclared transitive requires rely on.
    // renderProjectNpmrc keeps those flags and adds `registry=<mirror>` when the
    // deployment has one.
    // Dev local path (issue #41, D-196): npm symlinks a file: directory dep by default, and
    // the in-VM Vite then resolves the symlink's real path to a root-relative /vendor/facilis/
    // URL that escapes the preview scope. install-links copies the deps into node_modules
    // instead, so they resolve exactly like the registry packages the release path installs.
    ".npmrc": renderProjectNpmrc(d) + (local ? LOCAL_PACKAGES_NPMRC : ""),
    "README.md": files.readme,
    // The one build guide every template ships, from one constant (D-235): a project that
    // started static and grew a backend keeps the same guide as a full-stack one.
    [GUIDE_PATH]: GUIDE_MD,
    // The full-stack docs set (D-235); a static project has a content tree instead.
    ...files.docs,
    "scripts/check-pm.mjs": checkPm,
    // Dev local path (issue #41, D-196): de-symlink the framework packages after install so
    // the project tree deletes cleanly (the in-VM rm -rf fails ENOTDIR on the file: links).
    ...(local ? { "scripts/local-packages.mjs": LOCAL_PACKAGES_POSTINSTALL } : {}),
  };
}

/** Assemble one template: example sources first, then the IDE-owned files and overrides. */
export function assembleTemplate(
  assembly: TemplateAssembly,
  d: ResolvedDeployment = deployment,
  version: string = environmentVersion,
): ProjectTemplate {
  return {
    manifest: assembly.manifest,
    files: {
      ...assembly.example.files,
      ...projectFileTemplates(d, version, {
        packageJson: assembly.wrappers.packageJson(assembly.example.packageJson),
        readme: assembly.wrappers.readme,
        tsconfigInclude: assembly.wrappers.tsconfigInclude,
        docs: assembly.wrappers.docs,
      }),
      ...assembly.overrides,
    },
  };
}
