// The app-session snapshot: the preview jar, kept across kernel restarts (D-20261129-a-projects-app-session-survives-a-kernel-restart, issue #250).
//
// The preview Service Worker (ide/public/sw.js) is the only IDE-owned code that sees the two
// moments a cookie matters, so the protocol is:
//   SW -> page `vv-session-ask`  {id, port, path}   the Cookie header for this request path
//   page -> SW `vv-session-reply` {id, header}      that header, "" when there is none
//   SW -> page `vv-session-set`  {port, path, lines} a response's Set-Cookie lines
//
// Nothing is cached: the answer is computed per request from the model, so a revived Service
// Worker needs no re-handshake. The jar is never written outside the project's VFS subtree
// (`.facilis/session/cookies.json`, git-ignored by the project's `.facilis` rules, D-052); D-20261129-a-projects-app-session-survives-a-kernel-restart
// has the at-rest trade-off. The kernel honours a caller-supplied Cookie and skips its own jar
// (kernel-host/kernel.js `_attachCookies`), which is why the replay is the whole restore path.
import type { KernelBridge, KernelMessage } from "./kernel";
import {
  applySetCookie,
  formatSessionSnapshot,
  parseSessionSnapshot,
  sessionCookieHeader,
  type SessionCookie,
} from "./session-cookies";

/** The snapshot's location inside the project; resets and deletes remove it with the tree. */
export const SESSION_SNAPSHOT_PATH = ".facilis/session/cookies.json";

/** The slice of the IDE this module needs; the controller satisfies it structurally. */
export interface SessionSnapshotHost {
  bridge: KernelBridge;
  getSnapshot(): {
    workspaceFolders: readonly { rootPath: string }[];
    activeFolderId: string | null;
  };
  subscribe(listener: () => void): () => void;
}

/** The slice of `navigator.serviceWorker` used here, injectable so tests need no browser. */
export interface ServiceWorkerLink {
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  readonly controller: { postMessage(message: unknown): void } | null;
}

export interface SessionSnapshotDeps {
  /** Defaults to `navigator.serviceWorker`; null disables the protocol (non-browser). */
  serviceWorker?: ServiceWorkerLink | null;
  now?: () => number;
  /** Debounce before a changed jar is written; the last write wins. */
  writeDelayMs?: number;
}

/** One open project's jars, plus the load/write state of its file. */
interface RootSession {
  root: string;
  ports: Map<number, SessionCookie[]>;
  loaded: boolean;
  loading: Promise<void> | null;
  /** Set-Cookie lines seen before the file finished loading; applied on load, never dropped. */
  beforeLoad: Array<{ port: number; path: string; line: string }>;
  timer: ReturnType<typeof setTimeout> | null;
  /** The file's text as last written, so an unchanged jar never touches the VFS again. */
  written: string | null;
  /** `.facilis/.gitignore` already keeps the directory out of git. */
  ignored: boolean;
}

const DEFAULT_WRITE_DELAY_MS = 400;

// A cookie must never reach the project's git history. `.facilis` is dev-only state and the
// frameworks that create it seed this same `*` rule (D-052, packages/nitro dev-db-persistence);
// an imported project may have no `.facilis` at all, so the first write creates it. An existing
// file is never rewritten — the project graph extends it with its own allowlist (D-126).
const FACILIS_IGNORE = "# Facilis dev state (D-052): everything here is local.\n*\n";

function serviceWorkerLink(): ServiceWorkerLink | null {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker as unknown as ServiceWorkerLink;
}

/** Trailing-slash-free absolute path, the form the workspace folders and kernel events use. */
function normalizeRoot(root: string): string {
  return root.replace(/\/+$/, "");
}

class SessionSnapshots {
  private readonly host: SessionSnapshotHost;
  private readonly link: ServiceWorkerLink | null;
  private readonly now: () => number;
  private readonly writeDelayMs: number;
  private readonly roots = new Map<string, RootSession>();
  /** port -> root, learned from the kernel's `project-ready` (one tab may host several). */
  private readonly portOwner = new Map<number, string>();
  private readonly offProjectReady: () => void;
  private readonly offSubscribe: () => void;
  private disposed = false;

  constructor(host: SessionSnapshotHost, deps: SessionSnapshotDeps) {
    this.host = host;
    this.link = deps.serviceWorker === undefined ? serviceWorkerLink() : deps.serviceWorker;
    this.now = deps.now ?? Date.now;
    this.writeDelayMs = deps.writeDelayMs ?? DEFAULT_WRITE_DELAY_MS;
    this.offProjectReady = host.bridge.on("project-ready", (m) => this.onProjectReady(m));
    this.offSubscribe = host.subscribe(() => this.sync());
    this.link?.addEventListener("message", this.onMessage);
    this.sync();
  }

  dispose(): void {
    this.disposed = true;
    this.link?.removeEventListener("message", this.onMessage);
    this.offSubscribe();
    this.offProjectReady();
    for (const state of this.roots.values()) void this.flush(state);
    this.roots.clear();
    this.portOwner.clear();
  }

  /** Track the open project roots; a root that went away is flushed and forgotten. */
  private sync(): void {
    if (this.disposed) return;
    const live = new Set<string>();
    for (const folder of this.host.getSnapshot().workspaceFolders) {
      const root = normalizeRoot(folder.rootPath);
      live.add(root);
      if (!this.roots.has(root)) this.attach(root);
    }
    for (const [root, state] of this.roots) {
      if (live.has(root)) continue;
      void this.flush(state);
      this.roots.delete(root);
    }
  }

  private attach(root: string): void {
    const state: RootSession = {
      root,
      ports: new Map(),
      loaded: false,
      loading: null,
      beforeLoad: [],
      timer: null,
      written: null,
      ignored: false,
    };
    this.roots.set(root, state);
    state.loading = this.load(state);
  }

  /** Read the project's snapshot; a missing, corrupt or unreadable file is simply no cookies. */
  private async readText(path: string): Promise<string | null> {
    try {
      const reply = await this.host.bridge.request("vv-read", { path });
      return reply.ok === true && typeof reply.contents === "string" ? reply.contents : null;
    } catch {
      // A kernel that cannot answer leaves the app logged out; the boot must not depend on it.
      return null;
    }
  }

  private async load(state: RootSession): Promise<void> {
    const text = await this.readText(`${state.root}/${SESSION_SNAPSHOT_PATH}`);
    if (this.disposed || this.roots.get(state.root) !== state) return;
    for (const { port, cookies } of parseSessionSnapshot(text, this.now())) {
      state.ports.set(port, cookies);
    }
    // Cookies set while the file was loading still count: the jar is in memory, the file is
    // only its shadow, so applying them here cannot lose a login to a slow read.
    for (const { port, path, line } of state.beforeLoad) {
      state.ports.set(port, applySetCookie(state.ports.get(port) ?? [], line, path, this.now()));
    }
    state.beforeLoad = [];
    state.loaded = true;
    state.loading = null;
  }

  private async ensureLoaded(state: RootSession): Promise<void> {
    if (state.loaded) return;
    const pending = state.loading;
    if (pending) await pending;
  }

  /** The root a port belongs to: its recorded owner, or the only project this tab has open. */
  private rootFor(port: number): RootSession | null {
    const owner = this.portOwner.get(port);
    if (owner !== undefined) return this.roots.get(owner) ?? null;
    if (this.roots.size === 1) return [...this.roots.values()][0];
    return null;
  }

  private onProjectReady(message: KernelMessage): void {
    if (typeof message.dir !== "string" || typeof message.port !== "number") return;
    this.portOwner.set(message.port, normalizeRoot(message.dir));
  }

  private readonly onMessage = (event: MessageEvent): void => {
    if (this.disposed) return;
    const data = event.data as {
      type?: unknown;
      id?: unknown;
      port?: unknown;
      path?: unknown;
      lines?: unknown;
    } | null;
    if (data === null || typeof data !== "object") return;
    if (
      data.type === "vv-session-ask" &&
      typeof data.id === "string" &&
      typeof data.port === "number"
    ) {
      const path = typeof data.path === "string" ? data.path : "/";
      void this.answer(data.port, path).then((header) => this.reply(data.id as string, header));
      return;
    }
    if (
      data.type === "vv-session-set" &&
      typeof data.port === "number" &&
      Array.isArray(data.lines)
    ) {
      const path = typeof data.path === "string" ? data.path : "/";
      for (const line of data.lines) this.store(data.port, path, line);
    }
  };

  private async answer(port: number, path: string): Promise<string> {
    const state = this.rootFor(port);
    if (state === null) return "";
    await this.ensureLoaded(state);
    return sessionCookieHeader(state.ports.get(port) ?? [], path, this.now());
  }

  private reply(id: string, header: string): void {
    this.link?.controller?.postMessage({ type: "vv-session-reply", id, header });
  }

  /** Take one Set-Cookie line into the port's jar and schedule the write. */
  private store(port: number, path: string, line: unknown): void {
    const state = this.rootFor(port);
    if (state === null) return;
    if (!state.loaded) {
      state.beforeLoad.push({ port, path, line: String(line) });
      return;
    }
    const jar = applySetCookie(state.ports.get(port) ?? [], line, path, this.now());
    if (jar.length === 0) state.ports.delete(port);
    else state.ports.set(port, jar);
    this.scheduleWrite(state);
  }

  private scheduleWrite(state: RootSession): void {
    if (state.timer !== null) clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      state.timer = null;
      void this.flush(state);
    }, this.writeDelayMs);
  }

  /** Create `.facilis/.gitignore` (`*`) when the project has none, so the jar stays uncommitted. */
  private async ensureIgnored(state: RootSession): Promise<void> {
    if (state.ignored) return;
    const ignorePath = `${state.root}/.facilis/.gitignore`;
    const current = await this.readText(ignorePath);
    if (current === null || current.trim() === "") {
      await this.host.bridge.request("vv-write", { path: ignorePath, contents: FACILIS_IGNORE });
    }
    state.ignored = true;
  }

  private async flush(state: RootSession): Promise<void> {
    if (state.timer !== null) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    const ports = [...state.ports].map(([port, cookies]) => ({ port, cookies }));
    const contents = formatSessionSnapshot(ports, this.now());
    // Nothing changed since the last write: every vv-write bumps the tree and re-indexes the
    // Explorer, which an app that refreshes its session cookie per request would pay for.
    if (contents === state.written) return;
    const path = `${state.root}/${SESSION_SNAPSHOT_PATH}`;
    try {
      await this.host.bridge.request("vv-mkdirp", { path: path.replace(/\/[^/]+$/, "") });
      await this.ensureIgnored(state);
      await this.host.bridge.request("vv-write", { path, contents });
      state.written = contents;
    } catch {
      // Best-effort: a failed write costs a login after the next reload, never this one.
    }
  }
}

/**
 * Keep each open project's app session across kernel restarts. Install once per page, from
 * `IdeProvider`; the returned function removes the listeners.
 */
export function installSessionSnapshots(
  host: SessionSnapshotHost,
  deps: SessionSnapshotDeps = {},
): () => void {
  const sessions = new SessionSnapshots(host, deps);
  return () => sessions.dispose();
}
