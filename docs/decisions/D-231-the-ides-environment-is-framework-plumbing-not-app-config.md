# D-231 — The IDE's environment is framework plumbing, not app config
**Status:** accepted (2026-11-29)

**Context.** D-229 carries the IDE origin into a project's dev-server process as
`FACILIS_IDE_ORIGIN` in the run manifest's `env`. D-224's runtime-env resolver treats every
`FACILIS_*` name it finds that maps to no declared `runtime` key as a fatal boot error, and it
had no exception for the framework's own variables beyond the two build-only switches. The first
time an IDE preview booted with the bridge in place it answered `500` with
`FATAL runtime env FACILIS_IDE_ORIGIN no runtime key` and rendered nothing (issue #267): the
adapter was fine, the variable was simply rejected as an undeclared app key.

**Decision.** A boot ignores the environment names the framework injects, exactly as it already
ignores build-only switches and `FACILIS_PUBLIC_*`. The lists live in
`packages/core/src/runtime-config/ignored-env.ts`: `BUILD_ONLY_ENV` (unchanged) and
`FRAMEWORK_ENV`, which holds the IDE's dev-only bridge origin. The value is never mapped into
`runtime`, so an app cannot read it as config, and the resolver keeps reporting a genuine typo or
a known-but-undeclared key exactly as before. What changes is only that a name the framework
itself put in `process.env` cannot fail the app it is booting.

**Rejected.** Having every project declare a `runtime` key for the origin — app config would
carry framework plumbing and a project could shadow it. Renaming the variable out of the
`FACILIS_` namespace — D-229 pins the name and the adapter reads it from `process.env`.
Weakening the unknown-name check to a warning — that check is what catches an operator typo
before it boots with a wrong value, and D-224 makes it fatal on purpose.

**Consequences.** D-229's production-absence test no longer greps for the variable name: since
the resolver names it, the string can appear in a production boot that never reads it. The test
asserts the adapter's marker and its `installEgressBridge` function instead, which is what "no
adapter in production" means. A future framework-injected variable joins `FRAMEWORK_ENV`, and a
new `FACILIS_` name that is neither declared nor listed stays fatal.

**Verification.** `resolve.test.ts` resolves a `FACILIS_IDE_ORIGIN` environment with no problems
and no `runtime` entry; `packages/nitro`'s production-absence test stays green with the new
assertion; `pnpm ide:smoke` boots the preview of an IDE-created project (the run that proved the
defect).
