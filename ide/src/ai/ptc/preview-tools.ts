// The preview tool handlers (D-111): what the model may do to the running app.
//
// Arguments come from an untrusted sandboxed program, so they are validated here, before the
// app is started (a bad selector must not boot a dev server). Every handler goes through
// ensureRunning (D-231): the first call of a tab starts the app when nobody ever started it,
// and a call that cannot run returns the reason as data (available: false), never an exception.
// The project itself is never written.

import type { PreviewAccess } from "../preview-access";
import { PtcToolError, type PtcJson } from "./protocol";

type Args = Record<string, unknown>;
export type PreviewHandler = (args: Args) => Promise<PtcJson>;

const MAX_SELECTOR = 300;
const MAX_TEXT = 2_000;
const MAX_PATH = 300;
const MAX_DOM_CHARS = 8_000;
const WAIT_MAX_MS = 4_000;

function requiredString(args: Args, key: string, max: number): string {
  const value = args[key];
  if (typeof value !== "string" || value.trim().length === 0 || value.length > max) {
    throw new PtcToolError(
      "capability",
      key + " must be a non-empty string of at most " + max + " characters",
    );
  }
  return value;
}

function optionalString(args: Args, key: string, max: number): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length === 0 || value.length > max) {
    throw new PtcToolError(
      "capability",
      key + " must be a non-empty string of at most " + max + " characters",
    );
  }
  return value;
}

function optionalInteger(args: Args, key: string, min: number, max: number): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new PtcToolError(
      "capability",
      key + " must be an integer between " + min + " and " + max,
    );
  }
  return value;
}

function onRoute(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("..")) {
    throw new PtcToolError("capability", "path must be a project route starting with /");
  }
  return path;
}

export function createPreviewHandlers(access: PreviewAccess): Record<string, PreviewHandler> {
  /** The one gate every handler shares: the app is there, or here is why it is not. */
  async function guarded(run: () => Promise<PtcJson>): Promise<PtcJson> {
    const refusal = await access.ensureRunning();
    return refusal ?? run();
  }

  return {
    async preview_state() {
      return guarded(() => access.state());
    },
    async preview_console() {
      return guarded(async () => access.console());
    },
    async preview_network() {
      return guarded(async () => access.network());
    },
    async preview_dom(args) {
      const selector = optionalString(args, "selector", MAX_SELECTOR) ?? null;
      const maxChars = optionalInteger(args, "maxChars", 200, MAX_DOM_CHARS) ?? 2_000;
      return guarded(() => access.dom(selector, maxChars));
    },
    async preview_click(args) {
      const selector = requiredString(args, "selector", MAX_SELECTOR);
      return guarded(() => access.click(selector));
    },
    async preview_fill(args) {
      const selector = requiredString(args, "selector", MAX_SELECTOR);
      const text = requiredString(args, "text", MAX_TEXT);
      return guarded(() => access.fill(selector, text));
    },
    async preview_open(args) {
      const path = onRoute(requiredString(args, "path", MAX_PATH));
      return guarded(() => access.open(path));
    },
    async preview_screenshot() {
      return guarded(() => access.screenshot());
    },
    async preview_wait(args) {
      const selector = optionalString(args, "selector", MAX_SELECTOR) ?? null;
      const ms = optionalInteger(args, "ms", 100, WAIT_MAX_MS) ?? 1_000;
      if (selector === null && args["ms"] === undefined) {
        throw new PtcToolError("capability", "pass a selector or ms");
      }
      return guarded(() => access.wait(selector, ms));
    },
  };
}
