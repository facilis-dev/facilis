// The generated project has ONE config file: Nitro's options live in facilis.config.ts
// and facilis() mounts Nitro (SPEC Appendix B, D-034). These are string templates, so
// nothing typechecks them at build time — a stale `nitro.config.ts` or a re-added nitro
// import would only surface as a scaffold that does not boot in the WebContainer.

import { describe, expect, it } from "vitest";
import { tailwindVersion } from "@/deploy/current";
import { resolveDeployment } from "@/deploy/resolve";
import { createFacilisTemplate } from "./facilis-template";
import { projectFiles } from "./project-files";

const files = createFacilisTemplate().files;

type PackageJson = {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};
type Tsconfig = { include: string[] };

function parse<T>(name: string): T {
  return JSON.parse(projectFiles()[name]) as T;
}

describe("generated project docs", () => {
  // D-235: the guide and the docs set are IDE-owned files, written from one source, so the
  // full-stack wrapper and the template assembly must not disagree about them.
  it("ships the shared build guide and the project docs set", () => {
    const generated = projectFiles();
    expect(generated).toHaveProperty("GUIDE.md");
    expect(generated).toHaveProperty("docs/ARCHITECTURE.md");
    expect(generated).toHaveProperty("docs/AUTH.md");
    expect(generated).toHaveProperty("docs/DECISIONS.md");
    expect(generated["README.md"]).toContain("(./GUIDE.md)");
    expect(generated["README.md"]).toContain("(./docs/ARCHITECTURE.md)");
  });
});

describe("generated project config", () => {
  it("ships no nitro.config.ts", () => {
    expect(projectFiles()).not.toHaveProperty("nitro.config.ts");
  });

  it("never imports Nitro in vite.config.ts; the preset mounts it", () => {
    const viteConfig = files["vite.config.ts"];
    expect(viteConfig).not.toMatch(/from ["']nitro/);
    expect(viteConfig).not.toContain("nitro(");
    // One plugin (D-20261213): the preset composes the Tailwind v4 layer, facilis() — which
    // mounts Nitro in the same Vite dev server — and React, with the framework defaults.
    expect(viteConfig).toContain('import { facilis } from "@facilis.dev/vite";');
    expect(viteConfig).toContain("export default facilis();");
    expect(viteConfig).not.toContain("@vitejs/plugin-react");
    expect(viteConfig).not.toContain("@tailwindcss/vite");
  });

  it("keeps the in-VM Nitro runner in facilis.config.ts", () => {
    // The default node-worker runner needs worker_threads + import.meta.resolve, which
    // the WebContainer does not provide; without runner "self" vite dev never serves.
    expect(files["facilis.config.ts"]).toMatch(
      /nitro:\s*\{\s*devServer:\s*\{\s*runner:\s*"self"\s*\}\s*\}/,
    );
  });

  it("installs React's type packages for Monaco IntelliSense", () => {
    // The IDE feeds installed @types/*.d.ts to Monaco's TS service; without these the
    // template's src/App.tsx reports TS2307 "Cannot find module 'react'".
    const devDependencies = parse<PackageJson>("package.json").devDependencies;
    expect(devDependencies["@types/react"]).toBe("19.3.4");
    expect(devDependencies["@types/react-dom"]).toBe("19.3.0");
  });

  it("typechecks the template's own config", () => {
    const tsconfig = parse<Tsconfig & { compilerOptions: { types: string[] } }>("tsconfig.json");
    expect(tsconfig.include).not.toContain("nitro.config.ts");
    expect(tsconfig.include).toContain("facilis.config.ts");
    // The generated project is browser code: Vite's client types, no node globals.
    expect(tsconfig.compilerOptions.types).toEqual(["vite/client"]);
  });

  it("installs the Vite preset and pins the VM-only oxide binding to its engine", () => {
    // Tailwind CSS v4 is the v2 template's styling layer, and its toolchain reaches the project
    // through @facilis.dev/vite (D-20261213): the generated manifest must not declare the two
    // Vite plugins or the engine itself. The wasm32 oxide binding is generated-project only —
    // the VM reports process.arch "wasm32", so it resolves there, while the same dependency
    // breaks the host install with EBADPLATFORM — and moves with the framework's Tailwind pin.
    const devDependencies = parse<PackageJson>("package.json").devDependencies;
    expect(devDependencies["@facilis.dev/vite"]).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+$/);
    expect(devDependencies["@vitejs/plugin-react"]).toBeUndefined();
    expect(devDependencies["@tailwindcss/vite"]).toBeUndefined();
    expect(devDependencies["tailwindcss"]).toBeUndefined();
    expect(devDependencies["@tailwindcss/oxide-wasm32-wasi"]).toBe(tailwindVersion);
  });

  it("ships no UI kit, only the frontend dependency surface", () => {
    // Template v2 copies its shadcn-style primitives into src/components/ui, so the kit is
    // neither a dependency nor a vendored tarball: there is nothing to install or fetch.
    // The UI stack's libraries arrive through @facilis.dev/frontend — dependencies and a
    // stylesheet, not components (D-20261213) — which is why @base-ui/react is no longer a
    // direct dependency of the generated project.
    const pkg = parse<PackageJson>("package.json");
    expect(pkg.dependencies["@facilis.dev/ui"]).toBeUndefined();
    expect(JSON.stringify(pkg)).not.toContain("facilis-ui-");
    expect(pkg.dependencies["@facilis.dev/frontend"]).toBeDefined();
    expect(pkg.dependencies["@base-ui/react"]).toBeUndefined();
    // The components themselves still ship, copied into the project.
    expect(files["src/components/ui/button.tsx"]).toContain("BaseButton");
  });

  it("keeps the VM npm flags and adds no registry for the open profile", () => {
    // The IDE cannot pass npm flags except through this file: audit/update-notifier
    // are registry calls the container pays for and fund/progress are noise the IDE
    // mirrors into the browser.
    const open = projectFiles()[".npmrc"];
    for (const flag of ["audit=false", "fund=false", "progress=true", "update-notifier=false"]) {
      expect(open).toContain(flag);
    }
    expect(open).not.toContain("registry=");
  });

  it("writes the deployment's mirror into the generated .npmrc", () => {
    const managed = resolveDeployment({
      profile: "managed",
      company: { name: "Acme", domain: "facilis.acme.example" },
      packages: { registry: "https://npm.acme.example" },
      projects: { preview: { origin: "https://preview.facilis.acme.example" } },
    });
    const npmrc = projectFiles(managed)[".npmrc"];
    expect(npmrc).toContain("registry=https://npm.acme.example");
    for (const flag of ["audit=false", "fund=false", "progress=true", "update-notifier=false"]) {
      expect(npmrc).toContain(flag);
    }
  });

  it("writes the admission marker with the build's environment version", () => {
    const marker = JSON.parse(projectFiles(undefined, "2026.11")[".facilis/facilis.app.json"]) as {
      schemaVersion: number;
      template: string;
      environmentVersion: string;
    };
    expect(marker.schemaVersion).toBe(1);
    expect(marker.template).toBe("facilis");
    expect(marker.environmentVersion).toBe("2026.11");
  });
});
