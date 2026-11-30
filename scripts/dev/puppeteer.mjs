/**
 * Puppeteer driver for the IDE browser gates (smoke, multitab, prerender, PTC check, profiler).
 *
 * The browser is Puppeteer's own **Chrome for Testing**: `pnpm install` downloads the build
 * pinned by the `puppeteer` dependency, and this module launches it and exposes the page
 * surface the checks use. Nothing here installs a browser, downloads a package or builds an
 * environment: a gate runs on the host it was started on, and the only assumptions are the ones
 * every Chrome has (a writable profile directory, its system libraries, fonts).
 *
 * The delta the gates need is small:
 *
 *  - the traffic collectors (console, page errors, failed requests, downloaded bytes). Web
 *    Workers need their own CDP session: the kernel installs packages and fetches manifests
 *    there, and a worker's Network events never reach the page session;
 *  - a per-request timeout, so a wedged renderer fails the assertion that woke it instead of
 *    hanging the gate (issue #270);
 *  - the `beforeunload` dialog handling a headless Chrome still raises.
 *
 * Chrome is launched with `pipe: true`: the DevTools pipe doubles as a liveness pipe, so Chrome
 * exits when this process dies — including SIGKILL, where no `finally` can run.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import puppeteer from "puppeteer";

import { killGroup } from "../e2e-process.mjs";

/** A wedged renderer must fail its assertion, not hang the gate (issue #270). */
const REQUEST_TIMEOUT_MS = Number(process.env.CDP_TIMEOUT_MS) || 30_000;
const LAUNCH_TIMEOUT_MS = 30_000;
const BASE_FLAGS = [
  "--no-sandbox",
  "--disable-gpu",
  "--disable-dev-shm-usage",
  "--disable-crash-reporter",
  "--disable-breakpad",
  "--no-first-run",
];

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label + " timed out after " + ms + " ms")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * One collector per browser, with a per-page sink for page events: a worker target is not
 * page-scoped in CDP, so the kernel's install traffic (which is what `downloads()` exists for)
 * cannot be attributed to the tab that started it. Page console output and exceptions stay on
 * their own tab; only worker events are shared, and the smoke runs one active tab that
 * asserts on them.
 */
function createSink() {
  return { consoleEntries: [], pageErrors: [], failedRequests: [] };
}

function createCollectors() {
  const requests = new Map();
  const worker = createSink();
  const record = (session, sink = worker) => {
    session.on("Network.requestWillBeSent", (params) => {
      requests.set(params.requestId, { url: params.request.url, bytes: 0 });
    });
    session.on("Network.loadingFinished", (params) => {
      const entry = requests.get(params.requestId);
      if (entry) entry.bytes = params.encodedDataLength || 0;
    });
    session.on("Network.loadingFailed", (params) => {
      if (params.canceled) return;
      const entry = requests.get(params.requestId);
      sink.failedRequests.push(
        (params.errorText || "failed") + " " + (entry ? entry.url.slice(0, 200) : ""),
      );
    });
    session.on("Network.responseReceived", (params) => {
      const response = params.response || {};
      if (response.status >= 400)
        sink.failedRequests.push(response.status + " " + String(response.url || "").slice(0, 200));
    });
    session.on("Runtime.consoleAPICalled", (params) => {
      const text = (params.args || [])
        .map((arg) => arg.value ?? arg.description ?? arg.type)
        .join(" ");
      sink.consoleEntries.push({ type: params.type, text: String(text).slice(0, 500) });
    });
    session.on("Runtime.exceptionThrown", (params) => {
      sink.pageErrors.push(
        String(params.exceptionDetails?.exception?.description || "exception").slice(0, 800),
      );
    });
  };
  return { requests, worker, record };
}

const collectorsByBrowser = new WeakMap();

function collectorsFor(browser) {
  let collectors = collectorsByBrowser.get(browser);
  if (!collectors) {
    collectors = createCollectors();
    collectorsByBrowser.set(browser, collectors);
  }
  return collectors;
}

/** Instrument every non-page target: workers, service workers, and their nested workers. */
function watchChildTargets(browser, collectors) {
  const seen = new Set();
  const attach = (target) => {
    if (target.type() === "page" || target.type() === "browser" || seen.has(target)) return;
    seen.add(target);
    target
      .createCDPSession()
      .then((session) => {
        collectors.record(session);
        for (const domain of ["Network", "Runtime", "Log"]) {
          session.send(domain + ".enable").catch(() => {});
        }
      })
      .catch(() => {
        // A target that vanished before it could be attached has no traffic to collect.
      });
  };
  for (const target of browser.targets()) attach(target);
  browser.on("targetcreated", attach);
}

/**
 * A launch failure is either "no browser" or "browser cannot start on this host". The second one
 * hides: with `pipe: true` a child that cannot even `exec` surfaces as `Target closed` on a
 * protocol call, and the real diagnosis (a missing shared library) exists only in its stderr.
 * Both are host setup, so name the fix instead of passing Puppeteer's message through.
 */
async function withLaunchHint(error) {
  const message = String(error?.message ?? error);
  if (/Could not find Chrome/i.test(message)) {
    return new Error(
      "Chrome for Testing is not installed: run `pnpm install` (Puppeteer downloads the build\n" +
        "pinned in package.json), or set PUPPETEER_EXECUTABLE_PATH to a Chrome binary.\n" +
        message,
      { cause: error },
    );
  }
  const missing = await missingLibrary();
  if (!missing) return error;
  return new Error(
    "Chrome is installed but cannot start on this host — it is missing a shared library:\n" +
      `  ${missing}\n` +
      "Install the platform's Chrome dependencies (docs/DEV.md section 3), or set\n" +
      "PUPPETEER_EXECUTABLE_PATH to a browser that runs; `ldd <chrome binary>` lists every gap.\n" +
      message,
    { cause: error },
  );
}

/** Ask the binary itself: only a broken host answers with a shared-library line. */
async function missingLibrary() {
  // Puppeteer resolves the same two sources: the env override, else the downloaded build.
  const binary = process.env.PUPPETEER_EXECUTABLE_PATH ?? (await puppeteer.executablePath());
  if (!binary) return null;
  try {
    execFileSync(binary, ["--version"], { stdio: "pipe", timeout: 15_000 });
    return null;
  } catch (probe) {
    const stderr = String(probe?.stderr ?? "");
    return (
      stderr
        .split("\n")
        .find((line) => /shared librar|shared object file/.test(line))
        ?.trim() ?? null
    );
  }
}

/**
 * Launch Chrome for Testing. The returned handle mirrors the old raw-CDP one: `child` feeds the
 * run registry, `stop()` is the graceful teardown, `browser` is what the page helpers take.
 */
export async function launchChrome(options = {}) {
  const { profileDir, pipe = true, timeoutMs = LAUNCH_TIMEOUT_MS } = options;
  // FACILIS_PROFILE_DIR reuses one browser profile across local runs: OPFS keeps the kernel's
  // dependency snapshot and the package manager's store, so an iteration after the first does
  // not pay a cold install. The smoke's default stays a throwaway profile.
  const userDataDir = process.env.FACILIS_PROFILE_DIR || profileDir;
  if (userDataDir && !process.env.FACILIS_PROFILE_DIR) {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
  if (userDataDir) fs.mkdirSync(userDataDir, { recursive: true });
  // Extra switches for experiments (e.g. hosting the studio behind another hostname).
  // JSON array so switches with spaces survive: '["--host-resolver-rules=MAP x 127.0.0.1"]'
  const extraFlags = JSON.parse(process.env.FACILIS_CHROME_FLAGS_JSON || "[]");

  let browser;
  try {
    // No `executablePath`: Puppeteer resolves the binary itself — `PUPPETEER_EXECUTABLE_PATH`
    // when that is set, otherwise the build its own postinstall downloaded. One knob, and it is
    // Puppeteer's, so there is nothing of ours left to keep in step with it.
    browser = await puppeteer.launch({
      pipe,
      headless: true,
      userDataDir,
      args: [...BASE_FLAGS, ...extraFlags],
      protocolTimeout: REQUEST_TIMEOUT_MS,
      timeout: timeoutMs,
    });
  } catch (error) {
    throw await withLaunchHint(error);
  }

  const collectors = collectorsFor(browser);
  watchChildTargets(browser, collectors);
  return {
    browser,
    child: browser.process(),
    stop: (graceMs = 5_000) => closeBrowser(browser, graceMs),
  };
}

/** Close the browser, escalating to the process group if a wedged Chrome ignores the request. */
async function closeBrowser(browser, graceMs) {
  const pid = browser.process()?.pid;
  const closed = browser.close().catch(() => {});
  const timedOut = await Promise.race([closed.then(() => false), sleep(graceMs).then(() => true)]);
  if (!timedOut) return;
  if (pid) {
    killGroup(pid, "SIGTERM");
    await sleep(1_000);
    killGroup(pid, "SIGKILL");
  }
}

/**
 * Attach to a page target and expose the small surface the checks use. `evaluate` and
 * `screenshot` are Puppeteer's; `send` is the escape hatch for the few CDP-only operations
 * (viewport/touch emulation, key and touch events), bounded by the same timeout.
 */
export async function attachPage(target) {
  const browser = target.browser();
  const page = await target.page();
  if (!page) throw new Error("CDP target is not a page: " + target.url());
  // Chrome 158 raises the `beforeunload` prompt even in headless, and the pending prompt blocks
  // the navigation: without this, the reload a gate requests never happens (the older Debian
  // chromium auto-suppressed it). Accept it — a gate always means to leave the page — and
  // dismiss any other dialog so a stray alert cannot wedge the run.
  page.on("dialog", (dialog) => {
    const action = dialog.type() === "beforeunload" ? dialog.accept() : dialog.dismiss();
    action.catch(() => {});
  });
  const collectors = collectorsFor(browser);
  const own = createSink();
  const session = await target.createCDPSession();
  collectors.record(session, own);
  await Promise.all(
    ["Network", "Runtime", "Log"].map((domain) => session.send(domain + ".enable")),
  );
  return {
    page,
    target,
    evaluate: (expression) => page.evaluate(expression),
    screenshot: (file) => page.screenshot({ path: file }),
    send: (method, params = {}) =>
      withTimeout(session.send(method, params), REQUEST_TIMEOUT_MS, "CDP " + method),
    close: () => page.close(),
    get consoleEntries() {
      return own.consoleEntries.concat(collectors.worker.consoleEntries);
    },
    get pageErrors() {
      return own.pageErrors.concat(collectors.worker.pageErrors);
    },
    get failedRequests() {
      return own.failedRequests.concat(collectors.worker.failedRequests);
    },
    downloads: () => Array.from(collectors.requests.values()).filter((entry) => entry.bytes > 0),
  };
}

/** Open a new tab on `url` with its collectors already attached. */
export async function openPage(browser, url, options = {}) {
  const page = await browser.newPage();
  // A viewport (and the touch emulation that comes with it) must be in place *before* the
  // document loads: the shell reads its media queries while the modules evaluate and caches
  // the answer (run-consent.ts), so an override after the load leaves the tab on the desktop
  // run path even though it renders narrow.
  if (options.viewport) await page.setViewport(options.viewport);
  const attached = await attachPage(page.target());
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return attached;
}
