import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { frameworkPackageMinimums } from "@/deploy/current";
import { examplePackageJson, exampleProjectFiles } from "./example-template";
import { createFacilisTemplate, type FacilisManifest } from "./facilis-template";
import { HMR_HINT } from "./template-overrides";

const example = exampleProjectFiles();
const template = createFacilisTemplate();
const files = template.files;

describe("example project source", () => {
  it("reads the todo-app client, server, schema and locales", () => {
    expect(Object.keys(example)).toEqual(
      expect.arrayContaining([
        "src/app.tsx",
        "src/main.tsx",
        "src/lib/api.ts",
        "src/lib/theme.ts",
        "src/styles.css",
        "server/routes/api/todos/[id].patch.ts",
        "db/schema.ts",
        "locales/en.json",
        "locales/it.json",
        "index.html",
        ".gitignore",
        ".env.example",
        "vite.config.ts",
        "facilis.config.ts",
      ]),
    );
  });

  it("skips test files, the retired migrations directory and the example's own package.json/tsconfig", () => {
    expect(Object.keys(example).some((path) => path.includes(".test."))).toBe(false);
    // D-158: the folder is retired, so no example file may leak back into the template.
    expect(Object.keys(example).some((path) => path.startsWith("db/migrations/"))).toBe(false);
    expect(example).not.toHaveProperty("package.json");
    expect(example).not.toHaveProperty("tsconfig.json");
  });

  it("ships the example's dotfiles, read from disk and not from a build-time glob", () => {
    // Vite's `import.meta.glob` matches no dotfile in a production build (#301), so the
    // template imports them with plain `?raw` imports. Comparing against the file on disk
    // keeps that import honest: dropping it leaves the key absent here.
    const disk = (name: string): string =>
      readFileSync(join(import.meta.dirname, "../../../examples/todo-app", name), "utf8");
    expect(files[".gitignore"]).toBe(disk(".gitignore"));
    expect(files[".env.example"]).toBe(disk(".env.example"));
    // The install output the IDE writes after the scaffold commit stays out of the gate.
    expect(files[".gitignore"]).toContain("package-lock.json");
  });

  it("reads the package.json the generated one is built from", () => {
    const pkg = JSON.parse(examplePackageJson()) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    // Template v2 copies its UI primitives into src/components/ui: the v1 kit is gone, and
    // the UI stack's libraries come from the frontend package (D-20261213).
    expect(pkg.dependencies["@facilis.dev/ui"]).toBeUndefined();
    expect(pkg.dependencies["@facilis.dev/frontend"]).toBe("workspace:*");
    expect(pkg.dependencies["@base-ui/react"]).toBeUndefined();
    // The router is the framework's too: the project imports @facilis.dev/app, and the bare
    // package would give a pnpm install a second instance (D-20261213 §2/§3).
    expect(pkg.dependencies["@facilis.dev/app"]).toBe("workspace:*");
    expect(pkg.dependencies["react-router-dom"]).toBeUndefined();
    // Redundant entries stay out (issue #358): nitro is a required peer of @facilis.dev/nitro
    // and PGlite a dependency of @facilis.dev/db, so declaring one here installs a second copy;
    // the per-example lint script duplicated the root gate over the same sources.
    expect(pkg.dependencies["nitro"]).toBeUndefined();
    expect(pkg.dependencies["@electric-sql/pglite"]).toBeUndefined();
    expect(pkg.devDependencies["oxlint"]).toBeUndefined();
    expect(pkg.scripts["lint"]).toBeUndefined();
  });
});

// The generated project IS examples/todo-app (D-062). These assertions are the drift
// guard: changing the example must reach the template untouched, except for the small,
// explicit overrides below.
describe("generated template", () => {
  const OVERRIDES = new Set(["src/app.tsx", "src/styles.css", "facilis.config.ts"]);

  it("carries every example file, with untouched files byte-identical", () => {
    for (const [path, source] of Object.entries(example)) {
      expect(files[path], "missing " + path).toBeDefined();
      if (!OVERRIDES.has(path)) expect(files[path], path).toBe(source);
    }
  });

  it("keeps the smoke's HMR hint and ships no probe instrumentation", () => {
    // The smoke drives the framework endpoints from the IDE page (smoke-facilis.mjs), so a
    // user's starter must stay the example: no probe module, no auto-registration hook.
    expect(files["src/app.tsx"]).toContain(HMR_HINT);
    expect(files["src/app.tsx"]).not.toContain("runProbe");
    expect(files).not.toHaveProperty("src/lib/probe.ts");
    // The one IDE-only route is the liveness ping the write smoke edits.
    expect(files["server/routes/api/ping.get.ts"]).toContain("async () => ({ ok: true })");
  });

  it("gives the VM the in-process Nitro runner and a runnable release ref", () => {
    const config = files["facilis.config.ts"];
    expect(config).toContain('nitro: { devServer: { runner: "self" } }');
    expect(config).toContain('release: { ref: "main" }');
    // Everything else is the example's config.
    expect(config).toContain("roles: {");
    expect(config).toContain('locales: ["en", "it"]');
  });

  it("keeps the v2 Tailwind entry and appends the HMR hint in plain CSS", () => {
    // The example stylesheet is verbatim except for the appended IDE hint: v2 starts with
    // the package stylesheet (Tailwind v4 plus the stack's fonts and theme hooks), and the
    // hint pins only the class name the smoke replaces.
    expect(files["src/styles.css"]).toContain('@import "@facilis.dev/frontend/styles.css";');
    expect(files["src/styles.css"]).toContain(".muted {");
    // No v1 @facilis.dev/ui tokens: the v2 template does not define them.
    expect(files["src/styles.css"]).not.toContain("var(--space-4)");
    expect(files["src/styles.css"]).not.toContain("var(--pad-page)");
    expect(files["src/styles.css"]).not.toContain("var(--color-base-content)");
  });

  it("keeps the run manifest pointing at the example's entry", () => {
    expect(template.manifest.entry).toBe("src/app.tsx");
    // Sources only: the @facilis.dev packages install from npm (D-166), so no binary
    // asset is inlined into the create request any more.
    expect((template.manifest as FacilisManifest).assets).toEqual([]);
  });

  it("pins every @facilis.dev package to its own released version (D-198)", () => {
    const pkg = JSON.parse(files["package.json"]) as {
      dependencies: Record<string, string>;
    };
    for (const name of ["analyze", "auth", "core", "db", "nitro", "storage", "time"]) {
      expect(pkg.dependencies["@facilis.dev/" + name]).toBe(
        frameworkPackageMinimums["@facilis.dev/" + name],
      );
    }
    expect(pkg.dependencies["@facilis.dev/ui"]).toBeUndefined();
    expect(JSON.stringify(pkg)).not.toContain("workspace:");
    expect(JSON.stringify(pkg)).not.toContain("file:./vendor");
    expect(Object.keys(files).some((path) => path.startsWith("vendor/"))).toBe(false);
  });
});
