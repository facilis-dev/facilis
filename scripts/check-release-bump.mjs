#!/usr/bin/env node
// A change under packages/ must move every manifest version, in the same PR (AGENTS.md).
//
//   node scripts/check-release-bump.mjs --base origin/main
//
// The release is a tag (D-20261204): the deploy workflow publishes exactly the committed
// versions, so this check runs in CI, on the pull request, where the fix is one commit away.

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

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));
