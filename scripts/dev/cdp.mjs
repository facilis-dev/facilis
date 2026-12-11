// Raw Chrome DevTools Protocol client, kept for the CPU profiler (scripts/dev/profile-ide.mjs).
//
// The smoke gates use Playwright (scripts/dev/browser.mjs). The profiler still needs what
// Playwright's page API does not expose: one connection on which every target is attached with
// `Target.setAutoAttach {flatten: true}`, and commands addressed by the `sessionId` of the
// worker or page they profile. profile-kit.mjs owns that routing, so the transport stays raw
// and dependency-free — Node ships a global WebSocket.
//
// The browser is launched by browser-launch.mjs with `cdpPort: true` and handed over through
// `cdpEndpoint` (Chromium's own /json/version endpoint); this module never spawns a process.

import fs from "node:fs";

// A wedged renderer must fail the assertion that woke it, not hang the profiler forever: every
// CDP request has a budget unless the caller overrides it (issue #270).
const DEFAULT_REQUEST_TIMEOUT_MS = Number(process.env.CDP_TIMEOUT_MS) || 30_000;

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
    // The kernel installs packages from inside Web Workers, and their Network events arrive on
    // the worker's own CDP session: each attached target must be instrumented or the install
    // looks like it downloads nothing (and its failures are invisible).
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
