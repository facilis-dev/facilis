# D-20261211-resuming-an-interrupted-publish — Resuming an interrupted publish
**Status:** accepted (2026-12-11)

**Context.** On 2026-12-11 npm's provenance transparency log answered HTTP 500 ("Delays in package
publish with provenance") while the rest of the registry was healthy. A release publishes ten
packages one after another, so each attempt uploaded some and stopped at the first one the log
refused: 0.1.19 reached npm for five packages, 0.1.20 for five, 0.1.21 for two. D-198 refuses a
version npm already serves — deliberately, so a retry never mints a second version — so the run
could not simply be retried, and the only documented remedy was to bump every manifest again
(`docs/RELEASING.md`, "fix, bump again, tag again"). That repeated the same partial upload and
left a trail of orphan versions that no consumer can install as a set.

**Decision.** `scripts/publish-packages.mjs` accepts `--resume`: it publishes only the packages
whose committed version npm does not serve yet, then verifies the whole set as before. The
workflow turns it on when the run is a re-run (`github.run_attempt > 1`) or when a manual dispatch
sets `resume=true`; a fresh tag push stays strict, because a duplicate version there is a mistake
rather than an interruption. `docs/RELEASING.md` documents completing a set this way, and a
registry 5xx that never created the version is retried five times with backoff before the run
fails (D-20261211, same incident).

**Rejected.** Bumping on every failure (the previous guidance): it burns a version per attempt and
never yields a complete set while the registry is degraded. Making `--resume` the default: a tag
that republishes an existing version must fail loudly — that is the guard D-198 exists for — and
only a run that declares itself a resumption may skip packages.

**Consequences.** An interrupted release finishes on the same version and the tag still names one
version for all ten packages; the partial sets that already exist (0.1.19, 0.1.20, and 0.1.21 until
it is completed) stay on npm — npm never deletes — and are simply skipped by consumers, since the
scope's `latest` moves with the completed set. This does not weaken D-198: the version is still
declared by the manifests in a PR, the tag guard is unchanged, and a fresh publish of an existing
version still fails.

**Verification.**
| Check | Result |
|---|---|
| `pnpm test:scripts` | 9 files, 89 tests passed (two new: only the missing packages are selected) |
| `pnpm lint` | 0 errors; file-length OK; decisions OK |
| `--resume` dry run | not exercised against a degraded registry by design; the selection is unit-tested |
