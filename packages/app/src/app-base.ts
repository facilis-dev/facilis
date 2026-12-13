/**
 * The base path a project is mounted under (`docs/FRONTEND.md` §2).
 *
 * The IDE preview serves a project under `/preview/<port>/`; standalone it is at `/`. The
 * router's `basename` and `lib/api.ts`'s fetch prefix have to agree, so both read this one
 * helper. A port is numeric: `/preview/abc` is a project route, not a mounting prefix — the
 * same rule the framework's dev shim applies (D-237).
 */
const PREVIEW_BASE = /^\/preview\/\d+(?=\/|$)/;

/** `"/preview/3000"` inside the IDE preview, `""` for a normal deploy. */
export function appBasePath(pathname?: string): string {
  const path =
    pathname ?? (typeof globalThis.location === "undefined" ? "/" : globalThis.location.pathname);
  return PREVIEW_BASE.exec(path)?.[0] ?? "";
}
