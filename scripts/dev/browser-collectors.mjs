/**
 * Traffic collectors for the IDE browser gates (scripts/dev/browser.mjs).
 *
 * Playwright folds a dedicated worker's console output, errors and network requests into the
 * page that started it, so page events cover the kernel's install traffic — which is what
 * `downloads()` exists for. Service-worker traffic is not attributed to a page, so it is not
 * collected; no gate asserts on it.
 *
 * One collector lives per browser (keyed by the persistent context) with a sink per page, so a
 * second tab's output never leaks into the first. `downloads` stays browser-wide for the
 * local-packages check, which reads it after an install.
 */
function createSink() {
  return { consoleEntries: [], pageErrors: [], failedRequests: [] };
}

function createCollectors() {
  return { byPage: new WeakMap(), downloads: [], entries: new WeakMap() };
}

const collectorsByContext = new WeakMap();

function collectorsFor(context) {
  let collectors = collectorsByContext.get(context);
  if (!collectors) {
    collectors = createCollectors();
    collectorsByContext.set(context, collectors);
  }
  return collectors;
}

/** Content-Length is known when the response arrives; `sizes()` fills in chunked bodies later. */
function recordBytes(request, collectors) {
  const entry = collectors.entries.get(request);
  if (!entry) return;
  // Diagnostics for a redirect or an evicted response can throw; a collector must never fail
  // the gate it observes.
  try {
    const response = request.response();
    const length = Number(response?.headers()["content-length"]);
    if (Number.isFinite(length) && length > entry.bytes) entry.bytes = length;
  } catch {
    // No content length; sizes() below is the remaining source.
  }
  request
    .sizes()
    .then((sizes) => {
      const body = sizes?.responseBodySize ?? -1;
      if (body < 0) return;
      const total = body + Math.max(0, sizes?.responseHeadersSize ?? 0);
      if (total > entry.bytes) entry.bytes = total;
    })
    .catch(() => {});
}

function instrument(page, collectors) {
  const existing = collectors.byPage.get(page);
  if (existing) return existing;
  const sink = createSink();
  collectors.byPage.set(page, sink);
  page.on("request", (request) => {
    const entry = { url: request.url(), bytes: 0 };
    collectors.entries.set(request, entry);
    collectors.downloads.push(entry);
  });
  page.on("response", (response) => {
    try {
      if (response.status() >= 400)
        sink.failedRequests.push(response.status() + " " + response.url().slice(0, 200));
      recordBytes(response.request(), collectors);
    } catch {
      // A response that already went away contributes no traffic.
    }
  });
  page.on("requestfinished", (request) => recordBytes(request, collectors));
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText;
    // A navigation the gate itself replaced arrives as ERR_ABORTED, not as a broken request.
    if (failure === "net::ERR_ABORTED") return;
    sink.failedRequests.push((failure || "failed") + " " + request.url().slice(0, 200));
  });
  page.on("console", (message) => {
    const text = message.text();
    // Playwright also surfaces Chromium's network-log entries (an expected 401 probe included)
    // as console errors; the old CDP collector only saw page/worker console.* calls, and the
    // gates assert on those. Keep the same surface.
    if (text.startsWith("Failed to load resource:")) return;
    sink.consoleEntries.push({ type: message.type(), text: text.slice(0, 500) });
  });
  page.on("pageerror", (error) => {
    sink.pageErrors.push(String(error?.stack ?? error?.message ?? error).slice(0, 800));
  });
  return sink;
}

/** Attach the collectors to `page` once and expose its sink plus the browser-wide downloads. */
export function watchPage(page) {
  const collectors = collectorsFor(page.context());
  const sink = instrument(page, collectors);
  return {
    sink,
    downloads: () =>
      collectors.downloads.filter((entry) => entry.bytes > 0).map((entry) => ({ ...entry })),
  };
}
