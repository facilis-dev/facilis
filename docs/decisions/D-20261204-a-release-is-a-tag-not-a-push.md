# D-20261204-a-release-is-a-tag-not-a-push — A release is a tag, not a push

**Status:** accepted (2026-12-04)

**Context.** `deploy-ide` ran on every push to `main` that touched `ide/`, `packages/`,
`examples/`, `vendor/` or the toolchain config, and inferred "publish the packages" by diffing
the tree against the last release tag (D-183/D-184). The inference kept failing in the same
way: a merged `packages/` change whose manifests still named a published version reached the
deploy, the publish step refused it ("0.1.13 already exists on npm — a release is a manifest
edit"), and the job stopped **before** the IDE build. Because the tag is only created *after* a
successful publish, the next push hit the same wall: twice in one week, the site stayed on an
older build while `main` carried every fix since (2026-11-29 → 2026-12-03, and again from
2026-12-03 to the release below).

The deeper problem is the trigger. A publish is an irreversible, versioned act with a public
artifact; tying it to a side effect of merging made it both implicit and unblockable.

**Decision.**

- **The tag is the release.** `deploy-ide` runs on `push: tags: ["v[0-9]*"]` (plus
  `workflow_dispatch` for re-deploys and forced re-publishes). A push to `main` no longer
  deploys and no longer publishes.
- **The tag names the version.** The run fails before installing anything unless `vX.Y.Z`
  equals the version every `packages/*/package.json` carries, so a mismatched or stale tag can
  never publish the wrong set.
- **Publishing is explicit on a tag, inferred only on a manual run.** A tag push always
  publishes the committed set; a manual run keeps the D-184 tree rule so a re-deploy publishes
  nothing.
- **The bump is checked on the pull request.** `scripts/check-release-bump.mjs` fails CI when
  shipped `packages/` source changes without moving all manifests, which moves the failure
  from release time to the PR that causes it.
- **The IDE deploys the tagged commit**, not `main`'s tip, so a release ships what was reviewed
  and tagged.

D-077 (GitHub Actions builds and uploads `ide/dist` to Cloudflare Pages) and D-164 (one
release workflow; publishing rides the deploy) stand; this record changes only the trigger and
the validation around it. D-183/D-184 keep their meaning for the manual path: the tag remains
the git-visible ledger of what npm serves.

**Consequences.** Shipping now takes two deliberate acts (merge the bump PR, push the tag), and
that cost buys: a green-and-red signal that precedes the irreversible publish; `main` free to
carry work in progress without deploying it; and a release that can be re-run against the same
commit. A maintainer must remember the tag — the alternative, deploying every merge, is what
this record rejects. `docs/RELEASING.md` is the runbook.
