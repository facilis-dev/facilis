# D-20261211-development-version-markers-and-per-package-releases — Development version markers and per-package releases
**Status:** accepted (2026-12-11)

**Context.** D-198 already said that package versions may diverge and that the manifest is the
release, but the tooling contradicted it: `check-release-bump` required every shipped `packages/`
change to move **all ten** manifests, `release-check` required one shared version (`headline`), and
the tag guard required `v<headline>`. So every release uploaded ten packages, and `main` could
never say "this package's next version is X" without claiming the same for the other nine. On
2026-12-11 that cost three versions: npm's provenance transparency log answered 5xx, each publish
uploaded part of the set and stopped, and the only documented remedy — bump again — burned 0.1.19,
0.1.20 and part of 0.1.21 without ever producing a complete set (D-20261211's resume fixed the
interruption; this decision fixes the lockstep that made it expensive).

**Decision.**

- **Versions are per package, and `main` carries a development marker.** A package that changes
  moves to its next version with a `-dev` suffix (`0.1.21` → `0.1.22-dev`). The suffix means "the
  next release of this package"; it is not a release.
- **A development marker is never published.** `scripts/publish-packages.mjs` refuses any version
  with a prerelease suffix, and the release-tag guard refuses a tag whose manifests still carry
  one. The hosted IDE is only built from a release tag, because its per-package minimum table is
  compiled from the manifests (D-198) and a `-dev` minimum would not exist on npm. Local
  development is unaffected: a project in the IDE installs the workspace packages through
  `file:` references (D-196).
- **A release branch finalizes only the packages it releases.** `0.1.22-dev` becomes `0.1.22`;
  untouched packages keep their released version. The release set is what differs from the previous
  `release-*` tag, plus any committed version npm does not serve (an interrupted upload is
  repaired, not bumped).
- **The tag names the release, not a version.** Tags are `release-YYYYMMDD`; the GitHub Release
  notes carry the ledger of the packages published by that release. `release:check` now asks only
  that a changed package carry a `-dev` marker above its released version, and
  `release:status` treats a marker as the normal state of `main` (only a *published* marker is a
  problem).
- **Publishing is resumable by default.** A version npm already serves is skipped, so re-running a
  release completes it; the explicit `--resume` flag that D-20261211 introduced is gone because
  skipping is now the rule.
- **The docs say all of it**: `docs/RELEASING.md` explains the marker's role, why `main` never
  publishes, and how a release branch finalizes it.

**Rejected.** Publish the dev marker to a `dev` dist-tag on npm ("real SNAPSHOTs"): npm has no
snapshot repository — every upload is permanent — and the IDE gate ignores prerelease pins, so it
would buy nothing and pollute the registry. Keep bumping all ten manifests: it makes every release
an upload of packages that did not change, and it is what turned a registry incident into three
lost versions. Deploy the IDE from `main`: it would compile `-dev` minimums that npm does not
serve and gate every generated project.

**Consequences.** A release uploads only what changed, and an interrupted one is completed on the
same tag. `main` can carry several packages at different `-dev` versions while others stay at
their last release — the normal state between releases. The cost is one explicit step in a release
branch (strip the markers), which is the point: publishing stops being something that happens to
`main` by accident. D-198's core rules stay (the manifest is the version, publish exactly it,
per-package minimum); its lockstep wording is superseded by this decision, and D-183's tag format
becomes `release-YYYYMMDD` with a per-release ledger.

**Verification.**
| Check | Result |
|---|---|
| `pnpm test:scripts` | 9 files, 98 tests passed (marker rules, release-set selection, dev status states) |
| `pnpm lint` | 0 errors / 497 pre-existing warnings; file-length OK (1409 files); decisions OK (254) |
| `pnpm typecheck` | 24/24 tasks |
| `pnpm test` | 24/24 tasks; the IDE suite 309 files passed / 1 skipped |
| `pnpm build` | 15/15 tasks |
| `check-release-bump` on this branch | passes: no shipped `packages/` change, versions stay as they are |
