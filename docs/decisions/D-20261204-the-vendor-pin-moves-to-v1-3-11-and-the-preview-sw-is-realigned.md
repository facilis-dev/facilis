# D-20261204-the-vendor-pin-moves-to-v1-3-11-and-the-preview-sw-is-realigned — The vendor pin moves to v1.3.11 and the preview SW is realigned
**Status:** accepted (2026-12-04)

**Context.** `facilis/main` is now `23c9fcf` (`v1.3.11-23-g23c9fcf`) — upstream `v1.3.11`
(`3e86653`) plus 23 fork commits — while the IDE pinned `d2a8d52` (`v1.3.4-21`). Six
releases, 34 upstream commits. #142/#147 had ported only v1.3.5's `X-Frame-Options` hunk, and
the pin was already stale when that merged, so the rest of the Service Worker window was never
in the IDE at all. The SW half matters because the IDE keeps its **own** copy of
`packages/studio/public/sw.js` at `ide/public/sw.js`: neither the core bump nor upstream's
`sw.js` reaches the preview on its own.

**Decision.**
- **Bump the gitlink** to `23c9fcf`; the submodule worktree stays clean and is never edited
  (D-030). No Rust crate changed in the window, so the Wasm artifacts are the ones this pin
  builds.
- **Realign `ide/public/sw.js` as a three-way merge**, not a copy: old upstream (the previous
  pin) / new upstream / the IDE copy, so both sides survive. The seven SW commits to replay are
  the nested-frame ws/SSE tunnel (`a202b8d`), a preview's root-path navigations staying in the
  preview (`dd0006a`) and a root-path frame the app opens being served by its own tab
  (`7599cee`), the #57/#58/#59 follow-ups (`ce6f38f`), HMR on untagged wildcard hosts
  (`bb79d05`), a request from a window with no kernel routed to the kernel's window
  (`ca23a90`) and kernel hosts remembered across a Service Worker restart (`e23177d`).
- **The three local patches stay**: D-132's persisted routing state, D-227's capped preview
  timeout and D-230's session replay. `e23177d` makes the kernel-host persistence upstream's
  own (`https://vv.config/kernel-hosts`), so the D-132 blob no longer carries `hosts`; it
  keeps the frame→tab map, the per-boot token map and the per-tab keep-prefix sets. Two copies
  of the same state would race on restore, so the IDE drops its half rather than keeping both.
- **Re-run the fork's own SW gates against the patched copy** (overlay, vendor untouched):
  `spike-sw-routing`, `spike-sw-multitab`, `spike-sw-isolation-policy` and the new
  `spike-sw-nested-tunnel` (the gate for `a202b8d`). The IDE copy is the one that ships, so
  upstream's gates are only meaningful run against it.

**Not ported.** Upstream's `controller.ts`/`run-phase.ts` delta counts fetches from a kernel
`term-fetch` message instead of scraping the terminal. The pin still writes the spinner line
(`packages/core/terminal-feedback.js`), so the IDE's run-phase panel behaves exactly as
before; moving to `term-fetch` is a separate change. Upstream's `templates.ts` Nuxt 4
graduation is moot here — the IDE has no upstream template catalog (D-051).

**Consequences.** The preview gets the SW fixes from six releases, including the nested-frame
tunnel and the root-path routing classes, and the pin no longer trails the fork. The kernel-host
half of the persisted route now lives in upstream's key, so a future sync keeps one state
instead of two. `vendor/README.md`, `ide/README.md`, `docs/STATUS.md` and `docs/SPEC.md`
carry the new pin.
