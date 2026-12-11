# Releasing

A release is a **tag**, not a push (D-20261204). `main` can move freely: nothing reaches
`ide.facilis.dev` and nothing reaches npm until a maintainer tags a commit.

## What a release does

Pushing `vX.Y.Z` runs `.github/workflows/deploy-ide.yml`, which:

1. checks the tag names the committed version — `v0.1.14` must match every
   `packages/*/package.json` version, or the run stops before installing anything;
2. publishes the ten `@facilis.dev/*` packages at those committed versions, with provenance,
   and creates the GitHub Release whose notes carry the published ledger;
3. builds the IDE from the tagged commit — including the kernel Wasm and the vendored runtime
   assets, the TypeScript compiler among them — and uploads `ide/dist` to Cloudflare Pages;
4. verifies the production deployment (COOP/COEP, `sw.js`, the preview boot page, and the
   compiler asset the `typecheck` tool needs).

The IDE deploys the **tagged commit**, so tagging an older commit ships that commit, not
`main`'s tip.

## Cutting a release

```bash
# 1. A bump PR: every package version moves to one unpublished version, nothing else.
git switch -c chore/release-0-1-14 main
node -e '…'   # or edit the ten manifests; they must agree
git commit -am "chore(release): bump @facilis.dev packages to 0.1.14"
# open, review, merge

# 2. Tag the merged commit and push the tag.
git fetch origin main
git tag v0.1.14 origin/main
git push origin v0.1.14
```

Then watch `Deploy IDE` on that tag. A red run leaves the repository untouched apart from the
packages already published: fix, bump again, tag again — `0.1.14` can never be reused.

## Why a bump is always a PR

A `packages/` change and its version bump land together, because npm refuses a version it
already serves and the release publishes exactly what the manifests say. CI enforces it:
`node scripts/check-release-bump.mjs --base origin/main` (the `release:check` script) fails a
pull request that changes shipped `packages/` source without moving the manifests, and
`pnpm lint` keeps the decision files honest.

`pnpm release:status` tells you what is committed versus what npm serves.

## Completing an interrupted publish

A registry outage can stop `npm publish` after part of the set is already on npm (with
provenance, npm's transparency log answering 5xx is the usual cause). The version is then
*partly* served, and D-198 refuses to publish it again — the release must be **completed**, not
bumped:

```bash
gh workflow run deploy-ide.yml --ref main -f publish=true -f resume=true
```

`--resume` publishes only the packages npm does not serve yet and then verifies the whole set, so
the tag keeps naming one version for all ten packages. Re-running the failed job does the same
(`github.run_attempt > 1` turns it on); a fresh tag push stays strict, because a duplicate there
is a mistake, not an interruption.

Bumping instead leaves a version half on npm and a gap every consumer has to reason about: do it
only when the interruption cannot be completed (the published bytes are wrong).

## Re-deploying without a new version

Actions → **Deploy IDE** → *Run workflow* on `main`, with `publish` off: it rebuilds and
uploads the IDE and publishes nothing (the tree matches the last release tag). Turn `publish`
on only to re-upload a set whose npm publish failed part-way.

## What is not automated

- No deploy on push to `main`. Vercel-style continuous deploys are deliberately not used
  (D-077): the build needs the kernel toolchain, and shipping is a decision.
- The Cloudflare project and its custom domain are created once, by the first run and by hand
  respectively.
