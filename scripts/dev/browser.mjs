/**
 * Playwright driver for the IDE browser gates (smoke, multitab, prerender, PTC check, profiler).
 *
 * `launchChrome` (browser-launch.mjs) starts Chromium and owns its process lifecycle; this
 * module exposes the page surface the checks use, and browser-collectors.mjs owns the traffic
 * sinks. The delta they provide is small:
 *
 *  - the collectors (console, page errors, failed requests, downloaded bytes). Playwright
 *    attributes a dedicated worker's requests and console output to the page that started it,
 *    so page events cover the kernel's install traffic, which is what `downloads()` exists for;
 *  - a per-request timeout, so a wedged renderer fails the assertion that woke it instead of
 *    hanging the gate (issue #270);
 *  - the `beforeunload` dialog handling a headless Chromium still raises.
 */
import fs from "node:fs";

import { watchPage } from "./browser-collectors.mjs";

export { launchChrome } from "./browser-launch.mjs";

/** A wedged renderer must fail its assertion, not hang the gate (issue #270). */
const REQUEST_TIMEOUT_MS = Number(process.env.CDP_TIMEOUT_MS) || 30_000;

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
 * Put the viewport and touch emulation in place *before* the document loads: the shell caches
 * its media-query answer while the modules evaluate (run-consent.ts), so a later override leaves
 * the tab on the desktop run path even though it renders narrow.
 */
async function applyViewport(page, viewport) {
  // The override lives on the attached CDP session; a throwaway session would drop it on
  // detach before the document reads it.
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
    mobile: Boolean(viewport.isMobile),
  });
  await page.send("Emulation.setTouchEmulationEnabled", {
    enabled: Boolean(viewport.hasTouch),
    ...(viewport.hasTouch ? { maxTouchPoints: 1 } : {}),
  });
}

/**
 * Attach to a page and expose the small surface the checks use. `evaluate` and `screenshot`
 * are Playwright's; `send` is the escape hatch for the few CDP-only operations (viewport/touch
 * emulation, key and touch events), bounded by the same timeout.
 */
export async function attachPage(page) {
  if (!page || typeof page.evaluate !== "function") {
    throw new Error("attachPage expects a Playwright page");
  }
  // Chromium 158 raises the `beforeunload` prompt even in headless, and the pending prompt
  // blocks the navigation: without this, the reload a gate requests never happens. Accept it —
  // a gate always means to leave the page — and dismiss anything else so a stray alert cannot
  // wedge the run.
  page.on("dialog", (dialog) => {
    const action = dialog.type() === "beforeunload" ? dialog.accept() : dialog.dismiss();
    action.catch(() => {});
  });
  const { sink: own, downloads } = watchPage(page);
  const session = await page.context().newCDPSession(page);
  const send = (method, params = {}) =>
    withTimeout(session.send(method, params), REQUEST_TIMEOUT_MS, "CDP " + method);
  return {
    page,
    target: page,
    evaluate: async (expression) => {
      const attempt = () =>
        withTimeout(page.evaluate(expression), REQUEST_TIMEOUT_MS, "page.evaluate");
      try {
        return await attempt();
      } catch (error) {
        // A boot redirect or a Service Worker's `clients.claim()` can replace the document
        // between Playwright's wait and the evaluation; polling helpers re-run the same DOM
        // read, so retrying once on that specific error is safe and stops the gate from
        // failing on the race instead of on its assertion.
        if (
          !/Execution context was destroyed|navigated to another page/i.test(String(error?.message))
        ) {
          throw error;
        }
        await page.waitForLoadState("domcontentloaded").catch(() => {});
        return attempt();
      }
    },
    // Playwright's screenshot re-applies the context viewport, dropping an emulated mobile or
    // device-scale override; the raw CDP capture keeps the viewport the gate set (and its
    // device pixel ratio), which is what the old driver's screenshots showed.
    screenshot: async (file) => {
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(file, Buffer.from(data, "base64"));
    },
    send,
    close: () => {
      session.detach().catch(() => {});
      return page.close();
    },
    get consoleEntries() {
      return own.consoleEntries.slice();
    },
    get pageErrors() {
      return own.pageErrors.slice();
    },
    get failedRequests() {
      return own.failedRequests.slice();
    },
    downloads,
  };
}

/** Open a new tab on `url` with its collectors already attached. */
export async function openPage(browser, url, options = {}) {
  const page = await browser.newPage();
  const attached = await attachPage(page);
  if (options.viewport) await applyViewport(attached, options.viewport);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return attached;
}
