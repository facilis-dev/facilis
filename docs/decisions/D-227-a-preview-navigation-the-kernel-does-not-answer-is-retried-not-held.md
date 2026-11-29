# D-227 — A preview navigation the kernel does not answer is retried, not held blank
**Status:** accepted (2026-11-29)

A preview full reload that lands while the kernel's dev-server runtime is restarting can keep its
frame on `about:blank` (issue #248): the navigation request is never answered, the pane stays
empty, and Reload re-issues the same blocked request. Two separate defects made that state
permanent.

**Decision.**

1. **The address bar never shows a placeholder.** `PreviewDevtools.onPreviewFrameLoad` synced
   `location.pathname` from the frame on every load, and for the intermediate `about:blank`
   document that put `localhost:3000/blank` in the address bar. The sync now goes through
   `previewPathFromLocation`, which returns a path only for an `http(s)` document; browser error
   pages are skipped for the same reason.
2. **Reload re-issues the preview URL when there is no app location to reload.**
   `reloadPreviewTab` only calls `location.reload()` when the frame's document is the app;
   on a placeholder it bumps the tab nonce, which re-navigates to `/preview/<port>/<path>`.
3. **A restart reload is watched, bounded.** `PreviewRecovery` (`ide/src/vv/preview-recovery.ts`)
   is armed **only** by `reloadPort` — the dev server restart path — and retries the navigation
   after 2.5 s, then twice more (2.5 s, 5 s), reporting `preview.reconnecting` in the status bar.
   It disarms on a committed document, on a closed tab, and after the third retry.
   A **first** navigation is never armed: it may be a slow Vite compile (`optimizeDeps`), and
   retrying it would turn one slow load into a reload loop. That asymmetry is the acceptance
   criterion, and `preview-session.test.ts` covers both branches.
4. **The Service Worker caps the wait and answers with a retrying page.** The preview proxy held
   a request for 60 s and then returned a plain-text 504, which left the frame blank for the whole
   minute. `PREVIEW_TIMEOUT_MS` is 15 s; a timed-out **navigation** now gets
   `previewRetryHtml` — a small branded document that retries itself up to four times and then
   offers a Reload button — while a subresource still fails fast with the text 504.

**Why the SW change is carried here.** `ide/public/sw.js` forks Vivari's
`packages/studio/public/sw.js`, so the timeout behaviour is an IDE-side divergence to re-apply on
every sync, like the persisted preview-routing state (D-132). The file header lists both.

**Rejected.** Arming recovery on every navigation (it would interrupt slow compiles); raising the
SW timeout instead of rendering a page (a blank frame for a minute is the bug); recovering by
remounting the panel (that is the workaround users already apply); resolving pending kernel
requests explicitly on a dev-server restart — still unproven, and it needs a kernel change.

**Consequences.** Two extra modules of state in the preview panel (all timers bounded), one
retrying document in the SW, and a new `preview.reconnecting` key in both catalogues. A preview
whose dev server never comes back settles on the SW page with a manual Reload button instead of
an empty pane.

**Verification.** `preview-recovery.test.ts`, `preview-devtools.test.ts`,
`preview-url.test.ts` and `preview-session.test.ts` cover the placeholder predicate, the bounded
backoff, the disarm paths, the address-bar condition and the nonce-bump reload; `pnpm ide:smoke`
is green on the same build.
