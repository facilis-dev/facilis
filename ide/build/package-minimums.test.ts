// The minimum table is what a generated project pins and what the boot gate enforces
// (D-166/D-198). `main` carries a package's next version with a `-dev` marker
// (D-20261211), and those versions are never published, so the table must carry the
// released one.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { readPackageMinimums, readTailwindVersion, releasedVersion } from "./package-minimums.ts";

const roots: string[] = [];

function packagesDir(entries: Record<string, unknown>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "facilis-minimums-"));
  roots.push(root);
  for (const [name, manifest] of Object.entries(entries)) {
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest));
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("readPackageMinimums", () => {
  it("strips a -dev marker to the released version", () => {
    const table = readPackageMinimums(
      packagesDir({
        core: { name: "@facilis.dev/core", version: "0.1.22-dev" },
        db: { name: "@facilis.dev/db", version: "0.1.21" },
      }),
    );
    expect(table).toEqual({ "@facilis.dev/core": "0.1.22", "@facilis.dev/db": "0.1.21" });
  });

  it("skips private and non-facilis packages", () => {
    const table = readPackageMinimums(
      packagesDir({
        priv: { name: "@facilis.dev/priv", version: "0.1.0", private: true },
        other: { name: "left-pad", version: "1.3.0" },
      }),
    );
    expect(table).toEqual({});
  });

  it("rejects a package without a version", () => {
    expect(() => readPackageMinimums(packagesDir({ core: { name: "@facilis.dev/core" } }))).toThrow(
      "no released version",
    );
  });
});

/** The two framework manifests readTailwindVersion compares. */
function tailwindManifests(frontend: unknown, preset: unknown): Record<string, unknown> {
  return {
    frontend: { name: "@facilis.dev/frontend", dependencies: frontend },
    vite: { name: "@facilis.dev/vite", dependencies: preset },
  };
}

describe("readTailwindVersion", () => {
  it("reads the engine version the frontend package owns", () => {
    expect(
      readTailwindVersion(
        packagesDir(tailwindManifests({ tailwindcss: "4.3.5" }, { tailwindcss: "4.3.5" })),
      ),
    ).toBe("4.3.5");
  });

  it("fails the build when the preset pins a different engine version", () => {
    // The template would otherwise install an engine and a wasm binding from two releases.
    expect(() =>
      readTailwindVersion(
        packagesDir(tailwindManifests({ tailwindcss: "4.3.5" }, { tailwindcss: "4.3.6" })),
      ),
    ).toThrow("tailwindcss pins disagree");
  });

  it("fails the build when a manifest lost its tailwindcss dependency", () => {
    expect(() =>
      readTailwindVersion(packagesDir(tailwindManifests({ tailwindcss: "4.3.5" }, {}))),
    ).toThrow("no tailwindcss dependency");
  });
});

describe("releasedVersion", () => {
  it("keeps a final version and strips only the dev marker", () => {
    expect(releasedVersion("0.1.21")).toBe("0.1.21");
    expect(releasedVersion("0.1.22-dev")).toBe("0.1.22");
    expect(releasedVersion("0.1.22-beta")).toBe("0.1.22-beta");
  });
});
