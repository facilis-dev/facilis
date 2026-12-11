# D-20261210-the-browser-gates-run-on-playwright — The browser gates run on Playwright

**Status:** accepted (2026-12-10)

**Context.** D-234 moved the IDE gates from a hand-written raw-CDP client to Puppeteer, whose
postinstall downloaded a pinned Chrome for Testing. That download is now the only reason the
repository carries a browser stack: this machine already provides Playwright with its Chromium
in the shared browser cache, and the gates need a small page surface (`evaluate`, `screenshot`,
page-scoped CDP sends and traffic collectors), not Puppeteer-specific behaviour.

**Decision.** Puppeteer is removed from the repository. The gates drive **Chromium through
Playwright** (`playwright` pinned to 1.66.0) from `scripts/dev/browser.mjs`, with the launch and
process lifecycle in `browser-launch.mjs` and the traffic sinks in `browser-collectors.mjs`. The
page surface the checks use is unchanged: `launchChrome()`, `openPage()`, `attachPage()` and
the `page.send`/`evaluate`/`screenshot`/collector contract keep their names and shape.

- **No browser download.** The `playwright` package ships no browser, so `pnpm install` fetches
  none; `chromium.executablePath()` resolves the build already in `PLAYWRIGHT_BROWSERS_PATH`
  (default `~/.cache/ms-playwright`). A host without it runs `pnpm exec playwright install
  chromium` once.
- **Launch is a persistent context**, so `FACILIS_PROFILE_DIR` still reuses OPFS across runs and
  the default remains a throwaway profile. Playwright starts Chromium as its own process group;
  the browser PID from `SystemInfo.getProcessInfo` is what the run registry and `killGroup` reap,
  preserving the "browser exits with the gate" behaviour.
- **The profiler keeps raw CDP.** `profile-ide.mjs` requests `cdpPort: true`, and Chromium is
  additionally launched with `--remote-debugging-port`; its `/json/version` endpoint feeds
  `scripts/dev/cdp.mjs`, because Playwright's page API cannot expose flattened sessions.
- **Collectors use page events.** Playwright attributes dedicated-worker requests, console
  output and errors to the page that started them, so the worker targets D-234 attached to by
  hand are no longer needed. Chromium network-log entries that Playwright reports as console
  errors are filtered, matching what the old CDP collector saw. Service-worker traffic is not
  attributed to a page and is not collected; no gate asserts on it. `downloads()` keeps the `{ url, bytes }` shape from request
  sizes (Content-Length when a body has no size), which is what the local-packages registry
  check reads.

**Consequences.** `pnpm install` no longer downloads a browser and no longer needs
`PUPPETEER_SKIP_DOWNLOAD`; CI installs normally. Bumping the tested browser is a `playwright`
version bump, and the browser comes from the host cache. The driver is three small modules
instead of one 300-line file. The only behaviour not preserved is service-worker attribution in
the collectors (no gate asserts on it). D-234 is superseded and kept as history.

**Alternatives considered.** Keeping Puppeteer (rejected: two browser stacks and a redundant
download). Driving the installed Chromium with `connectOverCDP` from a self-spawned process
(rejected: it reimplements launch, executable resolution and failure diagnostics Playwright
already owns). Porting the profiler to Playwright CDP sessions (rejected: Playwright does not
expose flattened child sessions, and the raw client is profiler-only).
