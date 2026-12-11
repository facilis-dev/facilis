#!/usr/bin/env node
// A change under packages/ must mark that package's next version with `-dev`, in the same PR
// (D-20261211). Versions are per package: only the changed one moves.
//
//   node scripts/check-release-bump.mjs --base origin/main
//
// `-dev` is a development marker, not a release: main carries it, nothing publishes it, and a
// release branch replaces it with the final version (docs/RELEASING.md). The check therefore
// asks for a marker, not for a publishable number — the release tag guard is what refuses to
// publish one.

import path from "node:path";
import { pathToFileURL } from "node:url";

import { evaluate, verdict } from "./release-check.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function main(argv) {
  const index = argv.indexOf("--base");
  const base = index === -1 ? "origin/main" : argv[index + 1];
  if (!base) {
    console.error("check-release-bump: --base needs a ref");
    return 2;
  }
  const outcome = verdict(evaluate(REPO_ROOT, base));
  if (!outcome.ok) {
    console.error("::error::" + outcome.message);
    for (const file of outcome.detail ?? []) console.error("  " + file);
    return 1;
  }
  console.log(outcome.message);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
