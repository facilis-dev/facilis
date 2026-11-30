// Minimal Chrome DevTools Protocol client used by the IDE smoke test.
//
// No npm dependency on purpose: Playwright/Puppeteer are not repo dependencies and
// the only capability needed is "drive one page and screenshot it". Node 24 ships a
// global WebSocket, so the whole client is ~100 lines and stays inside the repo's
// 300-line-per-file rule.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { spawnGroup, stopGroup } from "../e2e-process.mjs";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const WATCHDOG = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "e2e-watchdog.mjs");
// A wedged renderer must fail the assertion that woke it, not hang the gate forever: every
// CDP request has a budget unless the caller overrides it (issue #270).
const DEFAULT_REQUEST_TIMEOUT_MS = Number(process.env.CDP_TIMEOUT_MS) || 30_000;

/** Shared-library dirs of a Debian sysroot prepared by scripts/dev/fetch-browser.sh. */
function sysrootLibraryPath(sysroot) {
  if (!sysroot) return "";
  const dirs = [
    path.join(sysroot, "usr/lib/x86_64-linux-gnu"),
    path.join(sysroot, "usr/lib/x86_64-linux-gnu/pulseaudio"),
    path.join(sysroot, "lib/x86_64-linux-gnu"),
    path.join(sysroot, "usr/lib"),
  ];
  return dirs.join(":");
}

export async function launchChrome(options) {
  const {
    chrome,
    profileDir: freshProfileDir,
    homeDir,
    sysroot,
    fontconfigFile,
    timeoutMs = 30000,
  } = options;
  // Extra switches for experiments (e.g. hosting the studio behind another hostname).
  // JSON array so switches with spaces survive: '["--host-resolver-rules=MAP x 127.0.0.1"]'
  const rawFlags = process.env.FACILIS_CHROME_FLAGS_JSON || "[]";
  const extraFlags = JSON.parse(rawFlags);
  // FACILIS_PROFILE_DIR reuses one browser profile across local runs: OPFS keeps the
  // kernel's dependency snapshot and the package manager's store, so an iteration after
  // the first does not pay a cold install. The smoke's default stays a throwaway profile
  // (a fresh, reproducible boot); use this only when iterating by hand.
  const profileDir = process.env.FACILIS_PROFILE_DIR || freshProfileDir;
  if (!process.env.FACILIS_PROFILE_DIR) fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });
  if (homeDir) fs.mkdirSync(homeDir, { recursive: true });

  const env = { ...process.env };
  if (sysroot) {
    env.LD_LIBRARY_PATH = [sysrootLibraryPath(sysroot), env.LD_LIBRARY_PATH]
      .filter(Boolean)
      .join(":");
  }
  if (fontconfigFile) env.FONTCONFIG_FILE = fontconfigFile;
  if (homeDir) env.HOME = homeDir;

  // The browser runs inside a watchdog-led process group: if this harness is SIGKILLed, the
  // liveness pipe closes and the watchdog reaps the whole Chromium tree (issue #270).
  const child = spawnGroup(
    process.execPath,
    [
      WATCHDOG,
      chrome,
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-crash-reporter",
      "--disable-breakpad",
      "--no-first-run",
      "--remote-debugging-port=0",
      "--user-data-dir=" + profileDir,
      ...extraFlags,
      "about:blank",
    ],
    { env, stdio: ["pipe", "ignore", "pipe"] },
  );
  const stderr = [];
  child.stderr.on("data", (chunk) => stderr.push(chunk.toString()));

  const portFile = path.join(profileDir, "DevToolsActivePort");
  const until = Date.now() + timeoutMs;
  let port = "";
  while (Date.now() < until && !port) {
    await sleep(200);
    try {
      port = fs.readFileSync(portFile, "utf8").split("\n")[0].trim();
    } catch {
      /* not up yet */
    }
  }
  if (!port) {
    await stopGroup(child, 1_000);
    throw new Error(
      "chrome did not open a DevTools port. stderr:\n" + stderr.join("").slice(-1500),
    );
  }
  const version = await (await fetch("http://127.0.0.1:" + port + "/json/version")).json();
  const client = await connect(version.webSocketDebuggerUrl);
  return { child, client, port, stop: (graceMs) => stopGroup(child, graceMs) };
}

export async function connect(wsUrl, options = {}) {
  const requestTimeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("CDP socket did not open within " + requestTimeoutMs + " ms"));
    }, requestTimeoutMs);
    ws.addEventListener(
      "open",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    ws.addEventListener(
      "error",
      () => {
        clearTimeout(timer);
        reject(new Error("CDP socket failed"));
      },
      { once: true },
    );
  });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();
  const settle = (id, outcome) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    if (outcome.error) entry.reject(outcome.error);
    else entry.resolve(outcome.result);
  };
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      settle(
        message.id,
        message.error
          ? { error: new Error(JSON.stringify(message.error)) }
          : { result: message.result },
      );
      return;
    }
    for (const listener of listeners) listener(message);
  });
  ws.addEventListener("close", () => {
    for (const id of pending.keys()) {
      settle(id, { error: new Error("CDP socket closed") });
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("CDP " + method + " timed out after " + requestTimeoutMs + " ms"));
      }, requestTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  return { ws, send, on: (listener) => listeners.add(listener), close: () => ws.close() };
}

/** Attach to an existing page target (e.g. a tab another page opened) and instrument it. */
export async function attachPage(client, targetId) {
  const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params = {}) => client.send(method, params, sessionId);
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Log.enable");
  await client.send(
    "Target.setAutoAttach",
    { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
    sessionId,
  );

  const consoleEntries = [];
  const pageErrors = [];
  const failedRequests = [];
  const requests = new Map();
  client.on((message) => {
    const params = message.params || {};
    // The kernel installs packages from inside Web Workers, and their Network events
    // arrive on the worker's own CDP session: each attached target must be instrumented
    // or the install looks like it downloads nothing (and its failures are invisible).
    if (message.method === "Target.attachedToTarget") {
      for (const method of ["Network.enable", "Runtime.enable", "Log.enable"]) {
        client.send(method, {}, params.sessionId).catch(() => {});
      }
      return;
    }
    if (message.method === "Network.requestWillBeSent") {
      requests.set(params.requestId, { url: params.request.url, bytes: 0 });
      return;
    }
    if (message.method === "Network.loadingFinished") {
      const record = requests.get(params.requestId);
      if (record) record.bytes = params.encodedDataLength || 0;
      return;
    }
    if (message.method === "Runtime.consoleAPICalled") {
      const text = (params.args || []).map((a) => a.value ?? a.description ?? a.type).join(" ");
      consoleEntries.push({ type: params.type, text: String(text).slice(0, 500) });
    } else if (message.method === "Runtime.exceptionThrown") {
      pageErrors.push(
        String(params.exceptionDetails?.exception?.description || "exception").slice(0, 800),
      );
    } else if (message.method === "Network.loadingFailed" && !params.canceled) {
      const record = requests.get(params.requestId);
      failedRequests.push(
        (params.errorText || "failed") + " " + (record ? record.url.slice(0, 200) : ""),
      );
    } else if (message.method === "Network.responseReceived") {
      const response = params.response || {};
      if (response.status >= 400)
        failedRequests.push(response.status + " " + response.url?.slice(0, 200));
    }
  });

  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || "evaluate failed");
    }
    return result.result.value;
  };
  const screenshot = async (file) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
  };
  const downloads = () => Array.from(requests.values()).filter((request) => request.bytes > 0);

  return {
    sessionId,
    send,
    evaluate,
    screenshot,
    consoleEntries,
    pageErrors,
    failedRequests,
    downloads,
  };
}

export async function openPage(client, url) {
  const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
  const page = await attachPage(client, targetId);
  await page.send("Page.navigate", { url });
  return page;
}
