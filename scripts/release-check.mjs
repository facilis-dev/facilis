// The rules behind `check-release-bump.mjs`: a shipped `packages/` change must move every
// manifest version in the same PR (AGENTS.md). Kept separate from the CLI so the test can
// import it without the shebang, which Vite's import analysis refuses.
//
// The release is a tag (D-20261204): the deploy workflow publishes exactly the committed
// versions, so an unbumped change is discovered at release time — after the merge, with main
// already stuck for every later release too. Running this in CI moves the failure to the PR.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const SCOPE = "@facilis.dev/";
/** Test-only edits never reach the tarball (publish-packages.mjs filters them). */
const NOT_SHIPPED = [/\.test\.tsx?$/, /\.test-fixtures\.ts$/, /\/test-fixtures\//];
const MANIFEST = /^packages\/[^/]+\/package\.json$/;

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
    .map((file) => ({ file: path.relative(root, file), ...JSON.parse(fs.readFileSync(file, "utf8")) }))
    .filter((manifest) => typeof manifest.name === "string" && manifest.name.startsWith(SCOPE))
    .map((manifest) => ({ file: manifest.file, name: manifest.name, version: manifest.version }));
}

/** The one version every manifest carries, or the reason it is not one version (D-198). */
export function headline(manifests) {
  const versions = [...new Set(manifests.map((m) => m.version))];
  if (versions.length === 1) return { version: versions[0], error: null };
  return { version: null, error: "the published manifests disagree on the version: " + versions.join(", ") };
}

function git(args, root) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) return { ok: false, error: (result.stderr || result.stdout || "").trim() };
  return { ok: true, out: result.stdout.trim() };
}

/**
 * Does a base..HEAD range carry a shipped packages/ change without a manifest version change?
 * An uncomputable diff fails the check instead of passing it: a check that cannot run must
 * never read as "nothing to release".
 */
export function evaluate(root, base) {
  const diff = git(["diff", "--name-only", base + "...HEAD"], root);
  if (!diff.ok) return { ok: false, error: "cannot diff against " + base + ": " + diff.error };
  const changed = diff.out.length === 0 ? [] : diff.out.split("\n");
  const shipped = changed.filter(isShippedPath).filter((file) => !MANIFEST.test(file));
  const manifests = readManifests(root);
  const versions = headline(manifests);
  if (versions.error !== null) return { ok: false, error: versions.error };
  const bumped = changed.some((file) => MANIFEST.test(file));
  return { ok: true, shipped, bumped, version: versions.version, manifests: manifests.length };
}

/** The one-line verdict the CLI prints, plus the files to name when it fails. */
export function verdict(result) {
  if (!result.ok) return { ok: false, message: "release check could not run: " + result.error };
  if (result.shipped.length === 0) {
    return { ok: true, message: "no shipped packages/ change; the version stays " + result.version };
  }
  if (result.bumped) {
    return {
      ok: true,
      message: "packages/ changed and every manifest is at " + result.version + " (" + result.manifests + " manifests)",
    };
  }
  return {
    ok: false,
    message:
      result.shipped.length +
      " shipped packages/ file(s) changed but no packages/*/package.json version did. " +
      "Bump all " +
      result.manifests +
      " manifests to one unpublished version in this PR (AGENTS.md): a release publishes the committed versions, so an unbumped change fails at release time.",
    detail: result.shipped.slice(0, 20),
  };
}
