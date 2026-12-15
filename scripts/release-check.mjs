// The rules behind `check-release-bump.mjs`: every shipped `packages/` change must mark that
// package's next version with a `-dev` suffix (D-20261211). A `-dev` version is a development
// marker: `main` carries it, nothing publishes it, and a release branch replaces it with the
// final version. Versions are per package — a change to one never moves the other nine — which
// is what D-198 already said and the old "bump all ten" rule contradicted.
//
// Kept separate from the CLI so the test can import it without the shebang, which Vite's
// import analysis refuses.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const SCOPE = "@facilis.dev/";
/** Test-only edits never reach the tarball (publish-packages.mjs filters them). */
const NOT_SHIPPED = [/\.test\.tsx?$/, /\.test-fixtures\.ts$/, /\/test-fixtures\//];
const MANIFEST = /^packages\/[^/]+\/package\.json$/;
/** Directories a package walk must never treat as another package (issue #352). */
const NOT_PACKAGES = new Set(["node_modules", "dist", ".turbo", "test-fixtures"]);
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function isShippedPath(file) {
  return file.startsWith("packages/") && !NOT_SHIPPED.some((re) => re.test(file));
}

/** The published manifests, as { file, name, version }. */
export function readManifests(root = REPO_ROOT) {
  const packages = path.join(root, "packages");
  return fs
    .readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(packages, entry.name, "package.json"))
    .filter((file) => fs.existsSync(file))
    .map((file) => ({
      file: path.relative(root, file),
      ...JSON.parse(fs.readFileSync(file, "utf8")),
    }))
    .filter((manifest) => typeof manifest.name === "string" && manifest.name.startsWith(SCOPE))
    .map((manifest) => ({ file: manifest.file, name: manifest.name, version: manifest.version }));
}

/** The member globs declared under `packages:` in pnpm-workspace.yaml. */
export function workspaceGlobs(root = REPO_ROOT) {
  const file = path.join(root, "pnpm-workspace.yaml");
  if (!fs.existsSync(file)) return [];
  const globs = [];
  let inPackages = false;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (/^packages:\s*$/.test(line)) {
      inPackages = true;
      continue;
    }
    if (!inPackages) continue;
    const entry = /^\s+-\s+"?([^"#]+)"?\s*$/.exec(line);
    if (entry) {
      globs.push(entry[1].trim());
      continue;
    }
    if (/^\S/.test(line)) break;
  }
  return globs;
}

/** Manifests a member glob resolves to: a star is one level deep, a plain path is the directory. */
function globManifests(root, glob) {
  const base = path.join(root, glob.replace(/\/\*$/, ""));
  if (!fs.existsSync(base)) return [];
  const candidates = glob.endsWith("/*")
    ? fs
        .readdirSync(base, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(base, entry.name, "package.json"))
    : [path.join(base, "package.json")];
  return candidates
    .filter((file) => fs.existsSync(file))
    .map((file) => path.relative(root, file));
}

/** Every manifest under a directory, at any depth, skipping generated and fixture trees. */
function manifestsUnder(directory) {
  const found = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || NOT_PACKAGES.has(entry.name)) continue;
    const child = path.join(directory, entry.name);
    const manifest = path.join(child, "package.json");
    if (fs.existsSync(manifest)) found.push(manifest);
    found.push(...manifestsUnder(child));
  }
  return found;
}

/**
 * Publishable `@facilis.dev/*` packages the release checks would not see: a manifest below
 * `packages/<name>/` (a nested package is not a workspace member, so never installed, marked or
 * published) or a non-private one anywhere else in the workspace (issue #352). Fixture manifests
 * live under `test-fixtures/` and are skipped like generated directories.
 */
export function placementProblems(root = REPO_ROOT) {
  const problems = [];
  const packagesDir = path.join(root, "packages");
  if (fs.existsSync(packagesDir)) {
    for (const manifest of manifestsUnder(packagesDir)) {
      const depth = path.relative(packagesDir, path.dirname(manifest)).split(path.sep).length;
      if (depth === 1) continue;
      problems.push(
        path.relative(root, manifest) +
          " is not a direct child of packages/: the release checks and publish-packages.mjs only see packages/<name>/package.json",
      );
    }
  }
  for (const glob of workspaceGlobs(root)) {
    if (glob.replace(/\/\*$/, "") === "packages") continue;
    for (const file of globManifests(root, glob)) {
      const manifest = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
      if (typeof manifest.name !== "string" || !manifest.name.startsWith(SCOPE)) continue;
      if (manifest.private === true) continue;
      problems.push(
        file +
          " publishes " +
          manifest.name +
          " outside packages/: a publishable package must live at packages/<name>/package.json",
      );
    }
  }
  return problems;
}

/** `0.1.22-dev` -> { parts: [0, 1, 22], prerelease: "dev" }; null when it is not semver. */
export function parseVersion(version) {
  const match = typeof version === "string" ? SEMVER.exec(version) : null;
  if (!match) return null;
  return {
    parts: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? null,
  };
}

/** True for a `-dev` marker: the next release of that package, carried by main, never published. */
export function isDevelopmentVersion(version) {
  const parsed = parseVersion(version);
  return parsed !== null && parsed.prerelease !== null;
}

/** Semver order over the release part, then a final version above its prereleases. */
export function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (left === null || right === null) return null;
  for (let index = 0; index < 3; index += 1) {
    if (left.parts[index] !== right.parts[index]) return left.parts[index] - right.parts[index];
  }
  if (left.prerelease === right.prerelease) return 0;
  if (left.prerelease === null) return 1;
  if (right.prerelease === null) return -1;
  return left.prerelease < right.prerelease ? -1 : 1;
}

/** The next development marker of a released version: `0.1.21` -> `0.1.22-dev`. */
export function nextDevelopmentVersion(version) {
  const parsed = parseVersion(version);
  if (parsed === null) return "0.0.1-dev";
  const [major, minor, patch] = parsed.parts;
  return `${major}.${minor}.${patch + 1}-dev`;
}

function git(args, root) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0)
    return { ok: false, error: (result.stderr || result.stdout || "").trim() };
  return { ok: true, out: result.stdout.trim() };
}

/** The version each manifest carried at `base`; a package absent there has `null`. */
export function readBaseVersions(root, base) {
  const versions = {};
  for (const manifest of readManifests(root)) {
    const show = git(["show", base + ":" + manifest.file], root);
    if (!show.ok) {
      versions[manifest.file] = null;
      continue;
    }
    try {
      versions[manifest.file] = JSON.parse(show.out).version ?? null;
    } catch {
      versions[manifest.file] = null;
    }
  }
  return versions;
}

/**
 * The marker rule, over packages that already carry `changed`/`baseVersion`: a changed package
 * must be on a `-dev` version above the released one it follows.
 */
export function markerProblems(packages) {
  const problems = [];
  for (const pkg of packages) {
    if (!pkg.changed) continue;
    if (parseVersion(pkg.version) === null) {
      problems.push({
        name: pkg.name,
        message: pkg.name + ": committed version " + JSON.stringify(pkg.version) + " is not semver",
      });
      continue;
    }
    if (!isDevelopmentVersion(pkg.version)) {
      problems.push({
        name: pkg.name,
        message:
          pkg.name +
          " changed but keeps " +
          pkg.version +
          ": mark the next version with -dev (e.g. " +
          nextDevelopmentVersion(pkg.version) +
          ")",
      });
      continue;
    }
    // The marker names the version after the released one, so it must sort above it.
    if (pkg.baseVersion !== null && parseVersion(pkg.baseVersion)?.prerelease === null) {
      const order = compareVersions(pkg.version, pkg.baseVersion);
      if (order !== null && order <= 0) {
        problems.push({
          name: pkg.name,
          message:
            pkg.name +
            ": the -dev marker " +
            pkg.version +
            " must be above the released " +
            pkg.baseVersion,
        });
      }
    }
  }
  return problems;
}

/**
 * Does the base..HEAD range carry a shipped packages/ change whose package is not marked with a
 * `-dev` version? A change already under a marker from an earlier PR passes: main keeps one
 * marker per package until a release finalizes it.
 */
export function evaluate(root, base) {
  const diff = git(["diff", "--name-only", base + "...HEAD"], root);
  if (!diff.ok) return { ok: false, error: "cannot diff against " + base + ": " + diff.error };
  const changed = diff.out.length === 0 ? [] : diff.out.split("\n");
  const shipped = changed.filter(isShippedPath).filter((file) => !MANIFEST.test(file));
  const manifests = readManifests(root);
  const baseVersions = readBaseVersions(root, base);

  const packages = manifests.map(({ file, name, version }) => {
    const directory = path.posix.dirname(file) + "/";
    return {
      file,
      name,
      version,
      baseVersion: baseVersions[file] ?? null,
      changed: shipped.some((entry) => entry.startsWith(directory)),
      development: isDevelopmentVersion(version),
    };
  });

  const problems = markerProblems(packages);

  return {
    ok: problems.length === 0,
    shipped,
    packages,
    problems,
    manifests: manifests.length,
    base,
  };
}

/** The one-line verdict the CLI prints, plus the lines to name when it fails. */
export function verdict(result) {
  if (!result.ok) {
    if (result.error) return { ok: false, message: "release check could not run: " + result.error };
    const names = new Set(result.problems.map((problem) => problem.name));
    return {
      ok: false,
      message:
        names.size +
        " changed package(s) without a -dev release marker (D-20261211): main carries the next version with -dev; only a release branch finalizes it",
      detail: result.problems.map((problem) => problem.message),
    };
  }
  if (result.shipped.length === 0) {
    return { ok: true, message: "no shipped packages/ change; versions stay as they are" };
  }
  const marked = result.packages
    .filter((pkg) => pkg.changed)
    .map((pkg) => pkg.name + "@" + pkg.version);
  return { ok: true, message: "marked for the next release: " + marked.join(", ") };
}
