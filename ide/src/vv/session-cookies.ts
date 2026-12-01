// The cookie model behind the app-session snapshot (D-20261129-a-projects-app-session-survives-a-kernel-restart, issue #250).
//
// The kernel keeps the app's session in an in-memory cookie jar, one per listening port
// (vendor/vivari/packages/kernel-host/cookie-jar.js, D-115). The jar dies with the kernel,
// so an IDE reload puts the generated app back on its login screen even though its data
// and its dev database are restored from the project VFS (D-036, D-052). The IDE cannot
// read that jar: it lives inside the kernel worker, no op exposes it, and vendor/vivari is
// read-only here (D-030). The snapshot is therefore taken at the seam the IDE owns — the
// preview Service Worker — and this module is its storage half: RFC 6265 rules trimmed to
// what the kernel jar implements, plus the on-disk format.
//
// The rules are deliberately the same ones cookie-jar.js applies, because this model has
// to agree with the jar it mirrors: identity is (name, path) rather than name, a Path-less
// cookie takes the request's default-path (the directory of the request, so a cookie set by
// `POST /api/login` must not reach `/`), path-match needs the boundary check (`/foo` must
// not match `/foobar`), Max-Age beats Expires and Max-Age=0 is a delete. Domain, Secure,
// SameSite and HttpOnly are parsed and ignored for the same reason they are in the jar: one
// host, no scheme, no cross-site request, and the header is ours to emit.

/** One jar entry. `seq` keeps RFC 6265 §5.3's creation order, which breaks ties in the header. */
export interface SessionCookie {
  name: string;
  value: string;
  path: string;
  /** Epoch ms of expiry, or null for a session cookie (kept until the app clears it). */
  expiresAt: number | null;
  seq: number;
}

/** Per-cookie and per-jar bounds, mirrored from cookie-jar.js (MAX_COOKIE_BYTES, MAX_COOKIES). */
export const SESSION_COOKIE_MAX_BYTES = 4096;
export const SESSION_COOKIES_MAX = 180;
/**
 * A sanity bound on the read, not a jar bound: a legal jar is 180 cookies of up to 4096 bytes
 * per port, so this only stops a foreign or hostile file from being parsed as one.
 */
export const SESSION_SNAPSHOT_MAX_BYTES = 1024 * 1024;
export const SESSION_SNAPSHOT_VERSION = 1;

/** RFC 6265 §5.1.4 default-path: the directory of the request path. */
export function defaultCookiePath(requestPath: string): string {
  const path = String(requestPath || "");
  if (!path.startsWith("/")) return "/";
  const lastSlash = path.lastIndexOf("/");
  if (lastSlash === 0) return "/";
  return path.slice(0, lastSlash);
}

/** RFC 6265 §5.1.4 path-match, with the boundary that keeps `/foo` off `/foobar`. */
export function cookiePathMatches(cookiePath: string, requestPath: string): boolean {
  const cp = cookiePath || "/";
  const rp = requestPath || "/";
  if (cp === rp) return true;
  if (!rp.startsWith(cp)) return false;
  return cp.endsWith("/") || rp[cp.length] === "/";
}

/** Strip a query string: cookie paths are matched against the path alone. */
function requestPathOnly(requestPath: string): string {
  return String(requestPath || "/").split("?")[0] || "/";
}

interface ParsedSetCookie {
  name: string;
  value: string;
  path: string | null;
  expiresAt: number | null;
  expired: boolean;
  maxAge?: number;
  expiresAbs?: number;
}

/** Parse one `Set-Cookie` line; null for anything unusable (a guest's malformed header must not throw). */
function parseSetCookie(line: unknown, requestPath: string, now: number): ParsedSetCookie | null {
  if (typeof line !== "string") return null;
  const parts = line.split(";");
  const first = parts[0] || "";
  const eq = first.indexOf("=");
  if (eq < 1) return null;
  const parsed: ParsedSetCookie = {
    name: first.slice(0, eq).trim(),
    value: first.slice(eq + 1).trim(),
    path: null,
    expiresAt: null,
    expired: false,
  };
  if (parsed.name === "") return null;
  for (const part of parts.slice(1)) {
    const at = part.indexOf("=");
    const key = (at < 0 ? part : part.slice(0, at)).trim().toLowerCase();
    const raw = at < 0 ? "" : part.slice(at + 1).trim();
    if (key === "path") {
      // A path that is not absolute is ignored, so the default-path applies.
      if (raw.startsWith("/")) parsed.path = raw;
    } else if (key === "max-age") {
      // A non-numeric Max-Age is ignored, per RFC 6265 §5.2.2.
      if (/^-?\d+$/.test(raw)) parsed.maxAge = Number(raw);
    } else if (key === "expires") {
      const at2 = Date.parse(raw);
      if (!Number.isNaN(at2)) parsed.expiresAbs = at2;
    }
  }
  // Max-Age beats Expires (RFC 6265 §5.3 step 3).
  if (parsed.maxAge !== undefined) {
    if (parsed.maxAge <= 0) parsed.expired = true;
    parsed.expiresAt = now + parsed.maxAge * 1000;
  } else if (parsed.expiresAbs !== undefined) {
    if (parsed.expiresAbs <= now) parsed.expired = true;
    parsed.expiresAt = parsed.expiresAbs;
  }
  if (parsed.path === null) parsed.path = defaultCookiePath(requestPath);
  return parsed;
}

/** Drop cookies that have expired by `now`; returns `jar` itself when nothing did. */
export function pruneSessionCookies(
  jar: readonly SessionCookie[],
  now = Date.now(),
): SessionCookie[] {
  const live = jar.filter((c) => c.expiresAt === null || c.expiresAt > now);
  return live.length === jar.length ? (jar as SessionCookie[]) : live;
}

/**
 * Apply one `Set-Cookie` line to `jar`. Returns a new array; expired cookies and oversized
 * ones are dropped rather than truncated (half a signed session id verifies as nothing).
 */
export function applySetCookie(
  jar: readonly SessionCookie[],
  line: unknown,
  requestPath: string,
  now = Date.now(),
): SessionCookie[] {
  const parsed = parseSetCookie(line, requestPath, now);
  if (!parsed) return jar as SessionCookie[];
  const next = pruneSessionCookies(jar, now);
  const path = parsed.path as string;
  const at = next.findIndex((c) => c.name === parsed.name && c.path === path);
  if (parsed.expired) {
    if (at < 0) return next;
    next.splice(at, 1);
    return next;
  }
  if (parsed.name.length + parsed.value.length > SESSION_COOKIE_MAX_BYTES) return next;
  const seq = at >= 0 ? next[at].seq : next.reduce((max, c) => Math.max(max, c.seq), -1) + 1;
  const cookie: SessionCookie = {
    name: parsed.name,
    value: parsed.value,
    path,
    expiresAt: parsed.expiresAt,
    seq,
  };
  if (at >= 0) next[at] = cookie;
  else next.push(cookie);
  // A jar with no bound is a guest setting cookies in a loop; evict the oldest, never this one.
  while (next.length > SESSION_COOKIES_MAX) {
    let oldest = 0;
    for (let i = 1; i < next.length; i++) if (next[i].seq < next[oldest].seq) oldest = i;
    if (next[oldest] === cookie) break;
    next.splice(oldest, 1);
  }
  return next;
}

/**
 * The `Cookie` header value for `requestPath`, or "" when nothing matches. Ordering follows
 * RFC 6265 §5.4 — longer paths first, then oldest — because some servers read only the first
 * occurrence of a name.
 */
export function sessionCookieHeader(
  jar: readonly SessionCookie[],
  requestPath: string,
  now = Date.now(),
): string {
  const path = requestPathOnly(requestPath);
  const out = jar.filter(
    (c) => (c.expiresAt === null || c.expiresAt > now) && cookiePathMatches(c.path, path),
  );
  out.sort((a, b) => b.path.length - a.path.length || a.seq - b.seq);
  return out.map((c) => `${c.name}=${c.value}`).join("; ");
}

/** One port's jar as it is written to disk. */
export interface SessionSnapshotPort {
  port: number;
  cookies: SessionCookie[];
}

interface SnapshotFile {
  v: number;
  ports: Record<
    string,
    Array<{ name: string; value: string; path: string; expiresAt: number | null }>
  >;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A project's jars from the snapshot file's text. Anything unrecognisable — a truncated
 * write, a foreign file, a newer format — yields no cookies: the app starts logged out,
 * which is the documented failure mode (D-20261129-a-projects-app-session-survives-a-kernel-restart) and never blocks the boot.
 */
export function parseSessionSnapshot(text: string | null, now = Date.now()): SessionSnapshotPort[] {
  if (typeof text !== "string" || text.length > SESSION_SNAPSHOT_MAX_BYTES) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isRecord(raw) || raw.v !== SESSION_SNAPSHOT_VERSION || !isRecord(raw.ports)) return [];
  const out: SessionSnapshotPort[] = [];
  for (const [key, entries] of Object.entries(raw.ports)) {
    const port = Number(key);
    // Ports are integers everywhere else (kernel `port | 0`, the SW's parseInt), so a
    // non-integer key is a foreign file, not a jar.
    if (!Number.isInteger(port) || port <= 0 || !Array.isArray(entries)) continue;
    let jar: SessionCookie[] = [];
    for (const entry of entries) {
      if (!isRecord(entry)) continue;
      const { name, value, path, expiresAt } = entry;
      if (typeof name !== "string" || typeof value !== "string" || name === "") continue;
      const cookiePath = typeof path === "string" && path.startsWith("/") ? path : "/";
      const expiry = typeof expiresAt === "number" && Number.isFinite(expiresAt) ? expiresAt : null;
      jar.push({ name, value, path: cookiePath, expiresAt: expiry, seq: jar.length });
    }
    jar = pruneSessionCookies(jar, now);
    if (jar.length > 0) out.push({ port, cookies: jar });
  }
  return out;
}

/** The snapshot file's text; expired cookies are dropped so a stale file does not grow. */
export function formatSessionSnapshot(
  ports: readonly SessionSnapshotPort[],
  now = Date.now(),
): string {
  const file: SnapshotFile = { v: SESSION_SNAPSHOT_VERSION, ports: {} };
  for (const { port, cookies } of ports) {
    const live = pruneSessionCookies(cookies, now);
    if (live.length === 0) continue;
    file.ports[String(port)] = live.map(({ name, value, path, expiresAt }) => ({
      name,
      value,
      path,
      expiresAt,
    }));
  }
  return JSON.stringify(file);
}
