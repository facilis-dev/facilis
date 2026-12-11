/**
 * Playwright launch and process lifecycle for the IDE browser gates (scripts/dev/browser.mjs).
 *
 * The browser is the Chromium build the `playwright` package resolves for this version: the
 * package ships no browser, so `pnpm install` downloads nothing and the gate uses the build the
 * host already has under PLAYWRIGHT_BROWSERS_PATH (default `~/.cache/ms-playwright`). Nothing
 * here installs a browser or builds an environment: a gate runs on the host it was started on,
 * and the only assumptions are the ones every Chromium has (a writable profile directory, its
 * system libraries, fonts).
 *
 * Playwright launches Chromium as its own process group. The browser PID comes from CDP
 * (`SystemInfo.getProcessInfo`), so the run registry and `killGroup` keep reaping the tree the
 * same way the raw-CDP driver did, even when the harness is SIGKILLed and no `finally` can run.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { chromium } from "playwright";

import { killGroup } from "../e2e-process.mjs";

const LAUNCH_TIMEOUT_MS = 30_000;
const BASE_FLAGS = [
  "--no-sandbox",
  "--disable-gpu",
  "--disable-dev-shm-usage",
  "--disable-crash-reporter",
  "--disable-breakpad",
  "--no-first-run",
];

/**
 * A launch failure is either "no browser" or "browser cannot start on this host". Both are host
 * setup, so name the fix instead of passing Playwright's message through; a broken host answers
 * only through the binary itself.
 */
async function withLaunchHint(error) {
  const message = String(error?.message ?? error);
  if (/Executable doesn.t exist|playwright install|is not found/i.test(message)) {
    return new Error(
      "Playwright's Chromium is not installed: run `pnpm exec playwright install chromium`,\n" +
        "or point PLAYWRIGHT_BROWSERS_PATH at the cache that already holds it.\n" +
        message,
      { cause: error },
    );
  }
  const missing = await missingLibrary();
  if (!missing) return error;
  return new Error(
    "Chromium is installed but cannot start on this host — it is missing a shared library:\n" +
      "  " +
      missing +
      "\n" +
      "Install the platform's Chromium dependencies (docs/DEV.md section 3);\n" +
      "`ldd <chromium binary>` lists every gap.\n" +
      message,
    { cause: error },
  );
}

async function missingLibrary() {
  let binary;
  try {
    binary = chromium.executablePath();
  } catch {
    return null;
  }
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

/** The browser process is a process-group leader, so its PID is the group `killGroup` signals. */
async function browserPid(browser) {
  const session = await browser.newBrowserCDPSession();
  try {
    const { processInfo } = await session.send("SystemInfo.getProcessInfo");
    return processInfo.find((entry) => entry.type === "browser")?.id ?? null;
  } catch {
    return null;
  } finally {
    session.detach().catch(() => {});
  }
}

/** `killGroupIfRunning` asks whether the process is still alive; a disconnected browser is not. */
function processHandle(browser, pid) {
  let exited = false;
  browser?.on("disconnected", () => {
    exited = true;
  });
  return {
    pid,
    get exitCode() {
      return exited ? 0 : null;
    },
    get signalCode() {
      return null;
    },
  };
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** The raw-CDP profiler connects to Chromium's own endpoint, which Playwright does not expose. */
async function cdpEndpointFor(port) {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    try {
      const response = await fetch("http://127.0.0.1:" + port + "/json/version");
      if (response.ok) return (await response.json()).webSocketDebuggerUrl;
    } catch {
      // The HTTP handler starts just after the process; poll until it answers.
    }
    await sleep(100);
  }
  throw new Error("Chromium did not open its CDP endpoint on port " + port);
}

/**
 * Launch Chromium through Playwright. The returned handle mirrors the old raw-CDP one:
 * `child` feeds the run registry, `stop()` is the graceful teardown, and `browser` is the
 * persistent context the page helpers take.
 */
export async function launchChrome(options = {}) {
  const { profileDir, timeoutMs = LAUNCH_TIMEOUT_MS, cdpPort = false } = options;
  // FACILIS_PROFILE_DIR reuses one browser profile across local runs: OPFS keeps the kernel's
  // dependency snapshot and the package manager's store, so an iteration after the first does
  // not pay a cold install. The smoke's default stays a throwaway profile.
  const sharedProfile = process.env.FACILIS_PROFILE_DIR;
  const ownProfile = !sharedProfile && !profileDir;
  const userDataDir =
    sharedProfile || profileDir || fs.mkdtempSync(path.join(os.tmpdir(), "facilis-browser-"));
  // A throwaway or per-run profile starts clean; the shared one is deliberately reused.
  if (!sharedProfile) fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  // Extra switches for experiments (e.g. hosting the studio behind another hostname).
  // JSON array so switches with spaces survive: '["--host-resolver-rules=MAP x 127.0.0.1"]'
  const extraFlags = JSON.parse(process.env.FACILIS_CHROME_FLAGS_JSON || "[]");
  const debugPort = cdpPort ? await freePort() : null;
  const args = [...BASE_FLAGS, ...extraFlags];
  if (debugPort) args.push("--remote-debugging-port=" + debugPort);

  let context;
  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: true,
      args,
      timeout: timeoutMs,
      handleSIGINT: false,
      handleSIGTERM: false,
      // The old driver's default: the shell reads its media queries during boot, so the
      // desktop pass pins its own 1440x900 viewport and the mobile pass overrides before load.
      viewport: { width: 800, height: 600 },
    });
  } catch (error) {
    throw await withLaunchHint(error);
  }

  const browser = context.browser();
  const child = processHandle(browser, browser ? await browserPid(browser) : null);
  const cdpEndpoint = debugPort ? await cdpEndpointFor(debugPort) : null;
  return {
    browser: context,
    context,
    child,
    cdpEndpoint,
    stop: (graceMs = 5_000) => closeBrowser(context, child, userDataDir, ownProfile, graceMs),
  };
}

/** Close the browser, escalating to the process group if a wedged Chromium ignores the request. */
async function closeBrowser(context, child, userDataDir, ownProfile, graceMs) {
  const closed = context.close().catch(() => {});
  const timedOut = await Promise.race([closed.then(() => false), sleep(graceMs).then(() => true)]);
  if (timedOut && child.pid) {
    killGroup(child.pid, "SIGTERM");
    await sleep(1_000);
    killGroup(child.pid, "SIGKILL");
  }
  if (ownProfile) fs.rmSync(userDataDir, { recursive: true, force: true });
}
