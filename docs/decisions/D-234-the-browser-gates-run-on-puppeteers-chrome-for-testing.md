# D-234 — The browser gates run on Puppeteer's Chrome for Testing
**Status:** superseded by D-20261210 (2026-12-10); kept as history
**Originally:** accepted (2026-11-30)

**Context.** D-021 installs the gate's browser as Debian's `chromium` package, downloaded with
apt and unpacked into a private sysroot because the sandbox has no browser and no root. The
gates drove it with a hand-written raw-CDP client (`scripts/dev/cdp.mjs`, 267 lines): WebSocket
transport, `DevToolsActivePort` polling and a watchdog specifically for the browser tree. None
of that is product code — it exists to approximate what Puppeteer already does — and it pinned
the gates to whatever Chromium the distro ships (156), so the browser users actually run could
not be tested: issue #270's freeze was only reproducible by hand.

**Decision.** The IDE gates drive **Chrome for Testing** through **Puppeteer**
(`scripts/dev/puppeteer.mjs`). The browser is the one Puppeteer downloads: the standard
postinstall of the `puppeteer` dependency fetches the build pinned in `package.json`, caches
it under `~/.cache/puppeteer` and is enabled in `pnpm-workspace.yaml` (`allowBuilds:
puppeteer: true`). There is **no install script, no apt, no sysroot, no custom browser
directory**: a gate runs on the host it was started on and needs what any Chrome needs — its
shared libraries and a font. Choosing a different binary is Puppeteer's
`PUPPETEER_EXECUTABLE_PATH`, not a variable of ours: the gates pass no `executablePath` at all. CI skips the download
(`PUPPETEER_SKIP_DOWNLOAD=true`) because no gate runs there. Chrome is launched with
`pipe: true`, so the DevTools pipe doubles as a liveness pipe: the browser exits with the
gate, including under SIGKILL, where no `finally` can run. The raw CDP client stays only for
the CPU profiler, which needs flattened sessions that Puppeteer's page API does not expose.
Containment is unchanged: host slot, run registry and reaper, suite budgets, global deadline,
`CDP_TIMEOUT_MS`, `FACILIS_PROFILE_DIR`.

**Rejected.** Keeping the hand-written client — a browser bump stays a distro-package change and
the transport remains ours to maintain. Playwright — same class of tool, but Puppeteer's
Chrome-for-Testing download plus the pipe transport is the smaller delta and keeps the existing
CDP escape hatch. The apt-downloaded sysroot — it is what made the gates pass only in the
sandbox they were written against: a private Debian userland to keep in step with Chrome's
libraries, instead of the system libraries every real host already has. System Chrome only — the
gates would test whatever the developer happens to have installed, with no pinned build.

**Consequences.** `pnpm install` now downloads ~170 MB once per host (cached by Puppeteer's
build id); bumping the tested browser is a `puppeteer` version bump and nothing else. A host
without Chrome's shared libraries or without fonts cannot run the gates — that is deliberate:
the gates target known systems rather than carrying a portable browser environment. Chrome 158
is the first pinned build, and it already surfaced two behaviours Debian 156 hid: the
`beforeunload` prompt is raised in headless and blocks a requested reload (the driver accepts
it), and the run gate caches its media queries at module evaluation (the mobile suite now
applies its viewport before the first navigation). `spikes/ide-audit`, `spikes/telemetry` and
the other browser spikes still import the removed raw launcher and reference the old sysroot;
they are historical spikes, are not run by any gate, and need a port if reused.

**Verification.** `pnpm ide:smoke` green 11/11 suites and 0 failures (artifact
`$FACILIS_TOOLING_DIR/smoke-artifacts/1796063744032`), `check-ptc-runner` 9/9, a SIGKILL of the
gate kills Chrome within a second with no orphan process group, and `pnpm lint`, `pnpm
typecheck`, `pnpm test`, `pnpm build` are green.
