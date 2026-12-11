# Releasing

A release is a **tag**, not a push (D-20261204). `main` moves freely: nothing reaches npm and
nothing reaches `ide.facilis.dev` until a maintainer tags a release commit.

## Versions: `-dev` on main, final in a release branch

Every published package (`packages/*/package.json`) carries its own version, and versions are
**per package**: a change to `core` never moves `ai`.

- **On `main`**, a package that changed carries its **next** version with a `-dev` suffix:
  `@facilis.dev/core` goes from the released `0.1.21` to `0.1.22-dev`. The suffix means "this is
  what the next release of this package will be". Changing the same package again later needs no
  new marker: it stays until a release replaces it.
- **A `-dev` version is a development marker, not a release.** It is never uploaded —
  `scripts/publish-packages.mjs` refuses it and the release-tag guard refuses a tag whose manifests
  still carry one. It is not "the IDE's version" either: the IDE has no version, and it compiles a
  per-package minimum table from the manifests of the commit it is built from. Local development
  never needs the number: a project in the IDE installs the workspace packages through `file:`
  references (D-196), so the markers are irrelevant in dev.
- **A release branch finalizes the markers it releases:** `0.1.22-dev` becomes `0.1.22`. Packages
  the release does not take keep their released version and are not uploaded.
- **CI enforces the marker**: `pnpm release:check` fails a pull request that changes a package's
  shipped files without setting that package to a `-dev` version above its released one.

## What a release does

Pushing a `release-YYYYMMDD` tag runs `.github/workflows/deploy-ide.yml`, which:

1. checks every manifest carries a final version — a `-dev` marker stops the run before the
   install;
2. publishes the packages whose committed version differs from the previous release tag, plus any
   committed version npm does not serve yet, with provenance. A version npm already serves is
   skipped, so **re-running completes an interrupted upload instead of bumping a version**. The
   first release under this scheme has no previous `release-*` tag: it publishes whatever npm does
   not serve, and a tag with nothing new fails instead of producing an empty release;
3. creates the GitHub Release named after the tag, whose notes carry the released ledger
   (`name@version` lines);
4. builds the IDE from the tagged commit — including the kernel Wasm and the vendored runtime
   assets, the TypeScript compiler among them — and uploads `ide/dist` to Cloudflare Pages;
5. verifies the production deployment (COOP/COEP, `sw.js`, the preview boot page, and the
   compiler asset the `typecheck` tool needs).

The IDE deploys the **tagged commit**, so tagging an older commit ships that commit, not `main`'s
tip.

## Cutting a release

```bash
git fetch origin main
git switch -c release/2026-12-11 origin/main

# Finalize ONLY the packages this release takes: strip -dev from their version.
#   core 0.1.22-dev -> 0.1.22
#   db   0.1.22-dev -> 0.1.22
#   ai   stays 0.1.21 (untouched, not published)
git commit -am "chore(release): 0.1.22 (core, db)"
# open the PR, review it, merge it (or tag the commit directly)

git tag release-2026-12-11 <the release commit>
git push origin release-2026-12-11
```

When that commit lands on `main`, the released packages keep their final version, and the next
change to one of them opens the next marker (`0.1.23-dev`).

Then watch `Deploy IDE` on the tag. A failed publish is **resumed**, never re-versioned: re-run the
failed job, or run the workflow on the same tag again — it uploads only what is missing. A failed
build after a successful publish is also a re-run of the same tag.

## Why the marker exists

npm refuses a version it already serves, and the release publishes exactly what the manifests say.
Without a marker, "main is ahead of npm" and "somebody forgot to bump" look identical, and the old
rule — every `packages/` change must move all ten manifests — turned every release into a
ten-package upload even when one package changed (D-198 already allowed versions to diverge; the
tooling did not). The marker keeps `main` honest and the release small: the number says what the
next release will be, and nothing publishes it.

## Completing an interrupted publish

A registry outage can stop `npm publish` after part of the release set is already on npm (with
provenance, npm's transparency log answering 5xx is the usual cause). Re-run the failed job — or
the workflow on the same tag — and the publish skips everything npm already serves. Do **not** bump
a version to work around it: that leaves a set half-published and a gap every consumer has to
reason about. Bumping is only for wrong bytes.

## Re-deploying the IDE without a release

Run `Deploy IDE` on the existing release tag:

```bash
gh workflow run deploy-ide.yml --ref release-2026-12-11
```

The workflow refuses a branch: `main` carries `-dev` markers that must never be published or
compiled into the hosted IDE's minimum table.

## Status and what is not automated

`pnpm release:status` compares every package's committed version with the npm `latest` dist-tag.
A `-dev` marker is the expected state of `main` and is not drift; a `-dev` version that npm
serves is a problem. No deploy happens on push to `main` (D-077); the Cloudflare project and its
custom domain are created once, by the first run and by hand respectively.
