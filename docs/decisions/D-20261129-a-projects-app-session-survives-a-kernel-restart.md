# D-20261129-a-projects-app-session-survives-a-kernel-restart — A project's app session survives a kernel restart
**Status:** accepted (2026-11-29)

**Context.** The generated app's session lives in the kernel's in-memory cookie jar, one per
listening port (D-115; `vendor/vivari/packages/kernel-host/cookie-jar.js`). The jar deliberately
outlives the dev server, but not the kernel: an IDE reload, a reopened tab or a new browser
session starts with an empty jar, while the project's files, its `node_modules` and its dev
database are all restored from the VFS (D-036, D-052). The app therefore asks for a login again
on every reopen although the account still exists — observed in the 0.1.12 re-test (issue #250).
The jar is unreachable from the IDE: it is a field of the `Kernel` instance inside the kernel
worker, no `vv-*` op exposes it, and `vendor/vivari` is a read-only submodule here (D-030). The
one IDE-owned seam that sees the same traffic is the preview Service Worker
(`ide/public/sw.js`), which both relays the request the jar answers and receives the response
the jar harvests.

**Decision.**

1. The IDE snapshots the jar per project and per port in `.facilis/session/cookies.json`
   (`.facilis` is dev-only project state, D-052; the directory's `*` ignore rules already cover
   the file and it dies with the project). A cookie's identity in the snapshot is `(name, path)`
   with RFC 6265's default-path, `Max-Age`/`Expires` lifetime, `Max-Age=0` as a delete, and the
   kernel's bounds (4096 bytes per cookie, 180 per jar) — the rules the kernel jar applies,
   because this model mirrors it (`ide/src/vv/session-cookies.ts`).
2. The snapshot is written from the preview Service Worker's view: it reports every `Set-Cookie`
   of a preview response to the page, which applies it to the model and writes the file. A
   missing, corrupt or unreadable file is an empty jar — the app starts logged out, the boot is
   unaffected — and the next `Set-Cookie` rewrites it, so a corrupt file heals itself.
3. The restore is a replay, not a refill: before relaying a preview request the Service Worker
   asks the page for the `Cookie` header of that request path. The kernel honours a
   caller-supplied `Cookie` and skips its own jar (`_attachCookies`), so the vendored kernel is
   untouched. Nothing is cached on either side: the header is computed per request from the
   model, so there is no stale copy to invalidate and a revived Service Worker needs no
   handshake.
4. Jars stay per project and per port: the model is keyed by the project root, a port is
   attributed to its owner by the kernel's `project-ready` event, and two projects on one origin
   never share a file. Logging out clears the snapshot because the app's clearing `Set-Cookie`
   is a delete; "Reset everything" and deleting the project remove it with the project's files.
5. Same-origin previews restore. The modes that route through the persistent bridge port (B and
   C, `VITE_PREVIEW_ORIGIN` / `VITE_PREVIEW_WILDCARD_DOMAIN`) talk to a bridge document instead
   of the IDE page and do not; the default same-origin preview (mode A) does, and that is what
   `pnpm ide:smoke` / `ide:smoke:multitab` exercise.

**Rejected alternatives.** *A cookie op in the vendored kernel* (`vv-cookies`, then bump the
submodule): the faithful place for it, but it is a change to the Vivari fork made in that
repository and consumed here as a pin (D-030) — not something a change to this repository may
introduce. *Keeping the snapshot in the Service Worker* (CacheStorage, the routing-state
precedent): CacheStorage is readable by every page on the origin, including a same-origin
preview, so one project could read another's session; the cookie stays in the project's VFS.
*Seeding the IDE with credentials or every template with a demo user*: rejected in D-115 and
still wrong — a cookie is app-issued session state, not a credential the IDE stores.

**Consequences — the trade-off this decision accepts.** A session cookie is now a secret at rest
in OPFS, readable by project code; the jar's in-memory life kept it out of reach
(`cookie-jar.js`: "nothing in this jar is reachable from page JavaScript"). The exposure is the
one the project's database and data already have: same origin, same profile, same machine, and
the preview is already same-origin with `allow-same-origin` (D-155/SEC-10). It is not a new class
of secret and it buys the "no friction" reopen. Logout and project deletion remove it; a shared
machine keeps the session until one of those, exactly as it already does for the app's data.
Rollback is deleting the restore path — the jar stays in memory as before, no migration.

**Verification.** `ide/src/vv/session-cookies.test.ts` (storage rules, header ordering, snapshot
codec, corrupt/foreign files) and `ide/src/vv/session-snapshots.test.ts` (the ask/reply/set
protocol, the write to the project VFS, logout clearing it, two projects kept apart, a corrupt
file as logged out); `pnpm ide:smoke` covers the preview seam end to end.
