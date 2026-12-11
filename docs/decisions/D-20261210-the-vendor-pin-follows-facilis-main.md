# D-20261210-the-vendor-pin-follows-facilis-main — The vendor pin follows facilis/main
**Status:** accepted (2026-12-10)

**Context.** The IDE pinned `23c9fcf` (`v1.3.11-23`) while the fork's `facilis/main` reached
`c1a3d74`: `v1.14.0` plus the fork's notes. One hundred and six commits and twelve released tags
(v1.4.0 … v1.14.0) separate the two pins.

The fork is now a **pure mirror**. Its `FORK.md` says it carries no code of its own: `master` is
`upstream/master` commit for commit (`09f0f1f`, upstream #105, the v1.14.0 release), and
`facilis/main` is `master` plus that one file. Every change the fork used to add has either been
merged upstream — the scoped boot restore (#100), the OPFS mirror lane (#101), the debugger's SSR
eval seam (#102), the host-Node note (#103) and `node:util.parseEnv` (#91) — or dropped by
decision. Two `backup/facilis-main-*` refs keep the previous tips reachable until this pin moves.

What the window changes downstream:

- `BootOptions` carries `deferRestoreRoots`, `deferCacheFiles` and `mirrorLane` upstream now;
  the previous bump already followed the regroup, and only the field order in the type moved.
- `packages/studio/public/sw.js` gains upstream #99: a request that the browser would send the
  guest server carries the guest's `Origin` (a navigation's comes from its referrer), so a server
  that refuses cross-site calls — `@nuxthub/functions` does — accepts its own page's POSTs.
- `2593192` makes a **deferred project's** creating syscalls work: a write, `O_CREAT`/`O_TRUNC`,
  a non-recursive `mkdir`, `symlink`, `link` and a rename onto a deferred directory replay the
  deferred parent first instead of answering `ENOENT`. That is the IDE's scoped-restore path
  (D-036): a tab boots with Home's roots deferred and must be able to write into one before the
  user opens it.

**Decision.**
- **Bump the gitlink** to `c1a3d74` (`v1.14.0-1-gc1a3d74`); the submodule worktree stays clean and
  is never edited (D-030).
- **Realign `ide/public/sw.js` as a three-way merge**, not a copy: old upstream (the previous
  pin) / new upstream / the IDE copy. The only upstream hunk is #99 (`Origin` forwarding); the
  three local patches stay — D-132 persisted preview routing, D-227 capped timeout, D-230 session
  replay.
- **Keep the `boot()` call as it is.** The three boot options are already fields of the fourth
  argument; the type's field order is not a contract, and `controller.ts` names them.
- **From here "align with the fork" is fetch + checkout of `facilis/main`**, because the fork
  carries nothing of its own: no PR branches to merge downstream, and the only file that can still
  diverge is the preview Service Worker. A new decision is needed for a downstream change (like
  this merge recipe), not for every release.

**Rejected.** Pinning upstream `master` (`maitrungduc1410/vivari`) instead of the fork:
`.gitmodules` names `facilis/main`, the backup refs and `FORK.md` live in the fork, and the
institution that produced this pin is the one that must stay reachable. Staying on `4c30d14`
(`v1.13.3`): `v1.14.0` is a superset, and `2593192` fixes a creating syscall inside a deferred
project, which is exactly what the IDE's restore path does. Copying upstream's `sw.js` instead of
merging it: it would drop the three IDE patches.

**Consequences.** The IDE runs on the engine the fork ships, one hundred and six commits ahead, with
the same boot options and a preview Service Worker that now forwards `Origin`; the secrets flow
documented in D-20261206 and SECRETS.md is unchanged (the `.env` binding arrived in #91 and stays).
`vendor/README.md`, `ide/README.md`, `docs/STATUS.md` and `docs/SPEC.md` carry the new pin, and
the fork's own notes replace the fork-alignment log this repository used to read.

**Verification.**
| Check | Result |
|---|---|
| `git submodule status` | clean at `c1a3d74…` (`v1.14.0-1-gc1a3d74`), no worktree edits |
| `pnpm lint` | 0 errors / 492 pre-existing warnings; `check-file-length` OK (1408 files, 7 baseline entries); theme gate OK; 250 decisions |
| `pnpm typecheck` | 24/24 tasks |
| `pnpm test` | 24/24 tasks; the IDE suite run uncached: 309 files passed / 1 skipped, 2465 tests passed / 1 skipped |
| `pnpm build` | 15/15 tasks |
| `pnpm ide:smoke --only facilis` | **PASSED**: 33 checks, 0 failures; kernel online, project created, the preview painted in 85.4 s, health/manifest/OpenAPI/401/session/db checks green, no page or console errors, no failed requests |
| preview SW | `node --check ide/public/sw.js` OK; the diff to the new upstream `sw.js` is the documented patch set only; upstream's routing (63), multitab (50), isolation-policy (38) and nested-tunnel (17) spikes pass against the IDE copy |
| `.env` | `packages/runtime/node/**` is byte-identical between `4c30d14` and `c1a3d74`, so the end-to-end proof from the previous pin (a project `.env` boots the Nitro dev server) still describes this pin |
