import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));
const REPO_ROOT = path.resolve(PACKAGE_ROOT, "../../");

type Manifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

/** The four examples, by directory name. */
function exampleManifests(): Array<[string, Manifest]> {
  const dir = path.join(REPO_ROOT, "examples");
  const entries: Array<[string, Manifest]> = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    entries.push([entry.name, readJson<Manifest>(path.join(dir, entry.name, "package.json"))]);
  }
  return entries.toSorted(([a], [b]) => a.localeCompare(b));
}

function declared(manifest: Manifest): Record<string, string> {
  return { ...manifest.dependencies, ...manifest.devDependencies };
}

describe("the examples' dependency surface", () => {
  it("declares no Vite plugin or Tailwind engine: the preset owns them", () => {
    // An example declares what it imports. These three reach a project through
    // @facilis.dev/vite, and declaring them again would install a second React transform.
    for (const [name, manifest] of exampleManifests()) {
      const entries = declared(manifest);
      for (const owned of ["@vitejs/plugin-react", "@tailwindcss/vite", "tailwindcss"]) {
        expect(entries[owned], name + " must not declare " + owned).toBeUndefined();
      }
    }
  });

  it("declares the preset instead", () => {
    for (const [name, manifest] of exampleManifests()) {
      expect(manifest.devDependencies?.["@facilis.dev/vite"], name).toBe("workspace:*");
    }
  });

  it("keeps the VM-only wasm bindings out of the examples", () => {
    // @rolldown/binding-wasm32-wasi, @tailwindcss/oxide-wasm32-wasi and the @emnapi/* pins are
    // template-only (D-090, DEV.md §6.1): on the host they are EBADPLATFORM for the examples.
    for (const [name, manifest] of exampleManifests()) {
      const entries = declared(manifest);
      for (const templateOnly of [
        "@rolldown/binding-wasm32-wasi",
        "@tailwindcss/oxide-wasm32-wasi",
        "@emnapi/core",
        "@emnapi/runtime",
      ]) {
        expect(entries[templateOnly], name + " must not declare " + templateOnly).toBeUndefined();
      }
    }
  });

  it("resolves exactly one @vitejs/plugin-react in the workspace lockfile", () => {
    // The dedupe assertion the "one React transform" criterion asks for: a second version in
    // the lock is a second transform instance in a generated project's install tree.
    const lock = readFileSync(path.join(REPO_ROOT, "pnpm-lock.yaml"), "utf8");
    const versions = new Set(
      [...lock.matchAll(/'@vitejs\/plugin-react@(\d[^'(\s]*)'/g)].map((match) => match[1]),
    );
    expect([...versions]).toEqual(["6.1.2"]);
  });
});

describe("the preset's own pins", () => {
  it("pins the Tailwind version @facilis.dev/frontend owns", () => {
    // One source of truth for the engine (D-20261213 §6): the frontend package owns
    // tailwindcss, the preset owns @tailwindcss/vite, and the IDE derives the in-VM oxide pin
    // from the same number. A drift here breaks that pin silently in a generated project.
    const frontend = readJson<Manifest>(path.join(REPO_ROOT, "packages/frontend/package.json"));
    const preset = readJson<Manifest>(path.join(PACKAGE_ROOT, "package.json"));
    expect(preset.dependencies?.tailwindcss).toBe(frontend.dependencies?.tailwindcss);
    expect(preset.dependencies?.["@tailwindcss/vite"]).toBe(frontend.dependencies?.tailwindcss);
  });
});
