# D-234 — The browser gates run on Puppeteer's Chrome for Testing
**Status:** accepted (2026-11-30)

**Context.** D-021 installs the gate's browser as Debian's `chromium` package unpacked into a
private sysroot, because the sandbox has no browser and no root. The gates drove it with a
hand-written raw-CDP client (`scripts/dev/cdp.mjs`, 267 lines): WebSocket transport,
`DevToolsActivePort` polling and a watchdog specifically for the browser tree. None of that is
product code — it exists to approximate what Puppeteer already does — and it pinned the gates to
whatever Chromium the distro ships (156), so the browser most users run could not be tested at
all: issue #270's freeze was only reproducible by hand.

**Decision.** The IDE gates drive **Chrome for Testing** through **Puppeteer**
(`scripts/dev/puppeteer.mjs`). `pnpm ide:browser` installs the browser with Puppeteer's own
installer into `$FACILIS_TOOLING_DIR/browser/puppeteer`, at the version pinned by the
`puppeteer` dependency in `package.json`; `pnpm install` never downloads it
(`allowBuilds: puppeteer: false`). The Debian `.deb` closure is still downloaded, but only for
its shared libraries and fonts — the chromium package itself is not unpacked and is not used.
Chrome is launched with `pipe: true`, so the DevTools pipe doubles as a liveness pipe: the
browser exits with the gate, including under SIGKILL, where no `finally` can run. The raw CDP
client stays only for the CPU profiler, which needs flattened sessions that Puppeteer's page API
does not expose. Everything the containment work added is unchanged: host slot, run registry and
reaper, suite budgets, global deadline, `CDP_TIMEOUT_MS`, `FACILIS_CHROME`,
`FACILIS_PROFILE_DIR`.

**Rejected.** Keeping the hand-written client — a browser bump stays a distro-package change and
the transport remains ours to maintain. Playwright — same class of tool, but Puppeteer's
Chrome-for-Testing download plus the pipe transport is the smaller delta and keeps the existing
CDP escape hatch. Installing both Debian chromium and Puppeteer's Chrome — two browsers, two
versions, and the gates would still test the wrong one.

**Consequences.** Bumping the tested browser is a `puppeteer` version bump and nothing else;
Chrome 158 is the first one, and it already surfaced two behaviours Debian 156 hid: the
`beforeunload` prompt is raised in headless and blocks a requested reload (the driver accepts
it), and the run gate caches its media queries at module evaluation (the mobile suite now applies
its viewport before the first navigation). `spikes/ide-audit` and `spikes/telemetry` still
import the removed raw launcher; they are historical spikes, are not run by any gate, and need a
port if reused.

**Verification.** `pnpm ide:smoke` green 11/11 suites and 0 failures (artifact
`$FACILIS_TOOLING_DIR/smoke-artifacts/1796063744032`), `check-ptc-runner` 9/9, a SIGKILL of the
gate kills Chrome within a second with no orphan process group, and `pnpm lint`, `pnpm
typecheck`, `pnpm test`, `pnpm build` are green.
