/**
 * The IDE preview base-path rule (D-237, issue #239).
 *
 * In the IDE a project is served under `/preview/<port>/`; standalone it is at `/`. The app
 * shell's `appBasePath()` (`@facilis.dev/app`) compensates, but every call site that writes
 * the production path — `fetch("/api/todos")`, an XHR, a third-party SDK — resolves against
 * the IDE origin and leaves the preview. This module is the one pure rule: the injected
 * client (`preview-base-client.ts`) embeds `PREVIEW_BASE_PATH_PATTERN` and mirrors the
 * decision, and `preview-base-client.test.ts` pins both implementations to the same table.
 * The app shell implements the same numeric-port rule; the two are asserted against the same
 * table so a project's basename, its fetches and this shim never disagree.
 */

/** Regex source for the preview base: `/preview/<port>`, the port numeric (the IDE frame URL). */
export const PREVIEW_BASE_PATH_PATTERN = "^/preview/\\d+(?=/|$)";

/**
 * Same-origin prefixes owned by the framework or the dev server, never an app route: the dev
 * endpoints, Vite's client and module ids, its out-of-root files and its dependency cache.
 */
export const PREVIEW_DEV_INTERNAL_PREFIXES: readonly string[] = [
  "/__facilis/",
  "/@vite/",
  "/@id/",
  "/@fs/",
  "/node_modules/",
];

const PREVIEW_BASE_RE = new RegExp(PREVIEW_BASE_PATH_PATTERN);

/** The `/preview/<port>` base a pathname is served under, or `""` for a standalone app. */
export function previewBasePath(pathname: string): string {
  return PREVIEW_BASE_RE.exec(pathname)?.[0] ?? "";
}

function pathnameOf(url: string): string {
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

function isDevInternal(pathname: string): boolean {
  return PREVIEW_DEV_INTERNAL_PREFIXES.some(
    (prefix) => pathname === prefix.slice(0, -1) || pathname.startsWith(prefix),
  );
}

/**
 * The URL to call instead, or `null` to leave the call exactly as written.
 *
 * Only a root-relative, same-origin URL is a candidate: `//host/x` and `/\host/x` are
 * protocol-relative to the URL parser and never a path. A URL already under a preview base
 * (this tab's or another one's) is left alone, so an `api()` call and a shimmed call never
 * double-prefix, and framework/dev-internal URLs are never rewritten.
 */
export function rewritePreviewUrl(url: string, base: string): string | null {
  if (base === "") return null;
  if (!url.startsWith("/") || url.startsWith("//") || url.startsWith("/\\")) return null;
  const pathname = pathnameOf(url);
  if (previewBasePath(pathname) !== "") return null;
  if (isDevInternal(pathname)) return null;
  return base + url;
}
