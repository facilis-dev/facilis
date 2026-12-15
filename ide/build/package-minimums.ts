// The released @facilis.dev/* versions, read at build time (D-198).
//
// Node code, like vite.deployment.ts: the app bundle must never import it. The IDE's
// per-package minimums are the versions committed in packages/*/package.json — not an
// environment variable and not a lockstep number, because the packages may diverge.

import fs from "node:fs";
import path from "node:path";

/**
 * A package on `main` carries its next version with a `-dev` marker (D-20261211) that is
 * never published. The IDE pins and gates on the last released version, so the marker is
 * stripped here instead of reaching a generated project's package.json.
 */
export function releasedVersion(version: string): string {
  return version.endsWith("-dev") ? version.slice(0, -"-dev".length) : version;
}

/**
 * Every non-private @facilis.dev/* package's released version, name -> version.
 * A package without a version is a build bug (it would compile a hole into the
 * minimum table), so this fails loudly instead of skipping silently.
 */
export function readPackageMinimums(packagesDir: string): Record<string, string> {
  const table: Record<string, string> = {};
  for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(packagesDir, entry.name, "package.json");
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      name?: unknown;
      version?: unknown;
      private?: unknown;
    };
    if (manifest.private === true) continue;
    if (typeof manifest.name !== "string" || !manifest.name.startsWith("@facilis.dev/")) continue;
    if (typeof manifest.version !== "string" || manifest.version === "") {
      throw new Error("package has no released version: " + manifestPath);
    }
    table[manifest.name] = releasedVersion(manifest.version);
  }
  // Stable key order: the compiled define is a build artifact and must not churn with
  // readdir order.
  return Object.fromEntries(Object.entries(table).toSorted(([a], [b]) => a.localeCompare(b)));
}

/**
 * The Tailwind version the generated template pins `@tailwindcss/oxide-wasm32-wasi` to (D-090).
 *
 * One source of truth (D-20261213 §6, SPEC v1.57 §4.2): `@facilis.dev/frontend` owns
 * `tailwindcss` and the stylesheet entry, `@facilis.dev/vite` owns the Vite plugin that
 * compiles it. The template used to read the example's devDependency, which meant dropping the
 * engine from an example silently changed the binding a generated project installed; reading
 * both manifests here makes a drift a build error instead.
 */
export function readTailwindVersion(packagesDir: string): string {
  const read = (packageDir: string): string => {
    const manifestPath = path.join(packagesDir, packageDir, "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      dependencies?: Record<string, string>;
    };
    const version = manifest.dependencies?.tailwindcss;
    if (typeof version !== "string" || version === "") {
      throw new Error("package has no tailwindcss dependency: " + manifestPath);
    }
    return version;
  };
  const engine = read("frontend");
  const preset = read("vite");
  if (engine !== preset) {
    throw new Error(
      "tailwindcss pins disagree: @facilis.dev/frontend " +
        engine +
        ", @facilis.dev/vite " +
        preset,
    );
  }
  return engine;
}
