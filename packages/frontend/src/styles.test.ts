import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { build } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

// The stylesheet's @source registration is load-bearing and silent when it breaks: Tailwind v4
// does not scan node_modules, so a missing registration drops every utility the package owns
// from the emitted CSS while the build stays green. These tests are that guard.
const PACKAGE_ROOT = join(import.meta.dirname, "..");
const FIXTURE_DIR = join(PACKAGE_ROOT, "test-fixtures/stylesheet");
const DIST = join(PACKAGE_ROOT, "dist");

function buildDist(): void {
  const entry = join(DIST, "toast.js");
  const source = join(PACKAGE_ROOT, "src/toast.ts");
  if (existsSync(entry) && statSync(entry).mtimeMs >= statSync(source).mtimeMs) return;
  const tsc = join(PACKAGE_ROOT, "node_modules/typescript/bin/tsc");
  execFileSync(process.execPath, [tsc, "-p", "tsconfig.build.json"], {
    cwd: PACKAGE_ROOT,
    stdio: "pipe",
  });
}

/** The CSS Vite emits for one fixture stylesheet, as text. */
async function emittedCss(entry: string): Promise<string> {
  const result = await build({
    configFile: false,
    root: FIXTURE_DIR,
    logLevel: "silent",
    plugins: [tailwindcss()],
    build: { write: false, rollupOptions: { input: join(FIXTURE_DIR, entry) } },
  });
  // A build with `write: false` never returns a watcher, but the type union allows one.
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((output) =>
    "output" in output ? output.output : [],
  );
  return outputs
    .filter((item) => item.type === "asset" && item.fileName.endsWith(".css"))
    .map((item) => ("source" in item ? String(item.source) : ""))
    .join("\n");
}

describe("the frontend stylesheet", () => {
  beforeAll(buildDist);

  it("emits a utility that exists only in the package's compiled sources", async () => {
    // The fixture directory holds no utility classes at all, so `toast-surface` reaching the
    // output proves the stylesheet's @source scanned dist/ — not that the build happened to
    // see the class somewhere else.
    const css = await emittedCss("index.css");
    expect(css).toContain(".toast-surface");
    // The utility's declarations travel with it: a theme's role token reaches sonner's CSS.
    expect(css).toContain("--normal-bg:var(--popover)");
  });

  it("emits nothing from the package when @source points elsewhere", async () => {
    // The red-green control: the same stylesheet with the registration broken.
    const styles = readFileSync(join(PACKAGE_ROOT, "styles.css"), "utf8");
    const probe = join(FIXTURE_DIR, "no-source.css");
    writeFileSync(probe, styles.replace('@source "./dist";', '@source "./no-such-dist";'));
    try {
      const css = await emittedCss("no-source.css");
      expect(css).not.toContain(".toast-surface");
    } finally {
      rmSync(probe, { force: true });
    }
  });

  it("registers the compiled sources of this package", () => {
    const styles = readFileSync(join(PACKAGE_ROOT, "styles.css"), "utf8");
    expect(styles).toContain('@import "tailwindcss";');
    expect(styles).toContain('@source "./dist";');
  });
});
