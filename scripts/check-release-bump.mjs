#!/usr/bin/env node
// A change under packages/ must mark that package's next version with `-dev`, in the same PR
// (D-20261211). Versions are per package: only the changed one moves.
//
// The same run refuses a publishable `@facilis.dev/*` package the release checks cannot see — a
// nested package or one that is not a direct child of packages/ (issue #352): it would be marked,
// versioned and released by nobody.
//
//   node scripts/check-release-bump.mjs --base origin/main
//
// `-dev` is a development marker, not a release: main carries it, nothing publishes it, and a
// release branch replaces it with the final version (docs/RELEASING.md). The check therefore
// asks for a marker, not for a publishable number — the release tag guard is what refuses to
// publish one.

import path from "node:path";
import { pathToFileURL } from "node:url";

import { evaluate, placementProblems, verdict } from "./release-check.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

function main(argv) {
  const index = argv.indexOf("--base");
  const base = index === -1 ? "origin/main" : argv[index + 1];
  if (!base) {
    console.error("check-release-bump: --base needs a ref");
    return 2;
  }
  const placement = placementProblems(REPO_ROOT);
  if (placement.length > 0) {
    console.error(
      "::error::" + placement.length + " package manifest(s) the release checks cannot see (issue #352)",
    );
    for (const problem of placement) console.error("  " + problem);
    return 1;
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
