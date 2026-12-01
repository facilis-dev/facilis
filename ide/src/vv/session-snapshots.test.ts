import { describe, expect, it, vi } from "vitest";
import {
  installSessionSnapshots,
  SESSION_SNAPSHOT_PATH,
  type SessionSnapshotHost,
} from "./session-snapshots";

type Bridge = ReturnType<typeof fakeBridge>;

function fakeBridge(read: (path: string) => string | null = () => null) {
  const requests: { type: string; path?: string; contents?: string }[] = [];
  const handlers = new Map<string, Set<(message: { type: string }) => void>>();
  return {
    on(type: string, handler: (message: { type: string }) => void) {
      let set = handlers.get(type);
      if (!set) handlers.set(type, (set = new Set()));
      set.add(handler);
      return () => set.delete(handler);
    },
    /** A kernel event, as the bridge delivers it to every subscriber. */
    emit(type: string, message: Record<string, unknown>) {
      for (const handler of handlers.get(type) ?? []) handler({ type, ...message });
    },
    async request(type: string, payload: Record<string, unknown> = {}) {
      const path = typeof payload.path === "string" ? payload.path : undefined;
      requests.push({ type, path, contents: payload.contents as string | undefined });
      if (type !== "vv-read") return { ok: true };
      const text = read(path ?? "");
      return text === null ? { ok: false } : { ok: true, contents: text };
    },
    requests,
  };
}

function fakeServiceWorker() {
  const listeners = new Set<(event: MessageEvent) => void>();
  const sent: unknown[] = [];
  return {
    addEventListener(type: string, listener: (event: MessageEvent) => void) {
      if (type === "message") listeners.add(listener);
    },
    removeEventListener(type: string, listener: (event: MessageEvent) => void) {
      if (type === "message") listeners.delete(listener);
    },
    controller: { postMessage: (message: unknown) => sent.push(message) },
    /** A message from the preview Service Worker. */
    dispatch(data: unknown) {
      for (const listener of listeners) listener({ data } as MessageEvent);
    },
    sent,
    listeners,
  };
}

function fakeHost(bridge: Bridge, roots: string[]) {
  let open = [...roots];
  const listeners = new Set<() => void>();
  return {
    bridge,
    getSnapshot: () => ({
      workspaceFolders: open.map((rootPath) => ({ rootPath })),
      activeFolderId: null,
    }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setRoots(next: string[]) {
      open = next;
      for (const listener of listeners) listener();
    },
  };
}

const cookies = (value: string) => [{ name: "sid", value, path: "/", expiresAt: null }];
const SNAPSHOT = (port: number, value = "abc") =>
  JSON.stringify({ v: 1, ports: { [String(port)]: cookies(value) } });

function setup(options: { roots?: string[]; read?: (path: string) => string | null } = {}) {
  const bridge = fakeBridge(options.read);
  const host = fakeHost(bridge, options.roots ?? ["/w/app"]);
  const link = fakeServiceWorker();
  // The fake bridge implements only the two ops this module uses (the repo's fakeBridge pattern).
  const dispose = installSessionSnapshots(host as unknown as SessionSnapshotHost, {
    serviceWorker: link,
    writeDelayMs: 10,
  });
  return { bridge, host, link, dispose };
}

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

const snapshotPath = (root: string) => `${root}/${SESSION_SNAPSHOT_PATH}`;

describe("session snapshot install", () => {
  it("answers an ask with the snapshot's header for the request path", async () => {
    const { link } = setup({
      read: (path) => (path === snapshotPath("/w/app") ? SNAPSHOT(3000) : null),
    });
    await flushAsync();
    link.dispatch({ type: "vv-session-ask", id: "a1", port: 3000, path: "/" });
    await flushAsync();
    expect(link.sent).toEqual([{ type: "vv-session-reply", id: "a1", header: "sid=abc" }]);
  });

  it("answers with an empty header for a missing snapshot and never throws", async () => {
    const { link } = setup({ read: () => null });
    await flushAsync();
    link.dispatch({ type: "vv-session-ask", id: "a1", port: 3000, path: "/" });
    await flushAsync();
    expect(link.sent).toEqual([{ type: "vv-session-reply", id: "a1", header: "" }]);
  });

  it("treats a corrupt snapshot as logged out — no error, boot unaffected", async () => {
    const { link } = setup({ read: () => "{{{ not json" });
    await flushAsync();
    link.dispatch({ type: "vv-session-ask", id: "a1", port: 3000, path: "/" });
    await flushAsync();
    expect(link.sent).toEqual([{ type: "vv-session-reply", id: "a1", header: "" }]);
  });

  it("writes the jar back to the project VFS when a response sets a cookie", async () => {
    vi.useFakeTimers();
    try {
      const { bridge, link } = setup({ read: () => null });
      await vi.advanceTimersByTimeAsync(0);
      link.dispatch({
        type: "vv-session-set",
        port: 3000,
        path: "/api/login",
        lines: ["sid=abc; Path=/; HttpOnly"],
      });
      await vi.advanceTimersByTimeAsync(20);
      const writes = bridge.requests.filter((r) => r.type === "vv-write");
      const write = writes.find((r) => r.path === snapshotPath("/w/app"));
      // A project without `.facilis/.gitignore` gets the framework's `*` rule first: a session
      // cookie must never reach the project's git history.
      expect(writes[0]?.path).toBe("/w/app/.facilis/.gitignore");
      expect(writes[0]?.contents).toContain("*");
      expect(JSON.parse(write?.contents ?? "{}")).toEqual({
        v: 1,
        ports: { "3000": [{ name: "sid", value: "abc", path: "/", expiresAt: null }] },
      });
      // The header served on the next request carries the new cookie.
      link.dispatch({ type: "vv-session-ask", id: "a2", port: 3000, path: "/" });
      await vi.advanceTimersByTimeAsync(0);
      expect(link.sent).toContainEqual({ type: "vv-session-reply", id: "a2", header: "sid=abc" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("never rewrites an existing .facilis/.gitignore and skips an unchanged jar", async () => {
    vi.useFakeTimers();
    try {
      const { bridge, link } = setup({
        read: (path) => (path === "/w/app/.facilis/.gitignore" ? "# project rules\n*\n" : null),
      });
      await vi.advanceTimersByTimeAsync(0);
      link.dispatch({ type: "vv-session-set", port: 3000, path: "/", lines: ["sid=abc; Path=/"] });
      await vi.advanceTimersByTimeAsync(20);
      const writes = bridge.requests.filter((r) => r.type === "vv-write");
      expect(writes.map((r) => r.path)).toEqual([snapshotPath("/w/app")]);
      // The same jar again is a no-op: every vv-write re-indexes the Explorer tree.
      link.dispatch({ type: "vv-session-set", port: 3000, path: "/", lines: ["sid=abc; Path=/"] });
      await vi.advanceTimersByTimeAsync(20);
      expect(bridge.requests.filter((r) => r.type === "vv-write")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears the snapshot when the app logs out (Max-Age=0)", async () => {
    vi.useFakeTimers();
    try {
      const { bridge, link } = setup({ read: () => SNAPSHOT(3000) });
      await vi.advanceTimersByTimeAsync(0);
      link.dispatch({
        type: "vv-session-set",
        port: 3000,
        path: "/api/logout",
        lines: ["sid=; Path=/; Max-Age=0"],
      });
      await vi.advanceTimersByTimeAsync(20);
      const write = bridge.requests.filter((r) => r.type === "vv-write").pop();
      expect(JSON.parse(write?.contents ?? "{}")).toEqual({ v: 1, ports: {} });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps two projects' jars apart, keyed by the port the kernel reported", async () => {
    const { bridge, host, link } = setup({
      roots: ["/w/a", "/w/b"],
      read: (path) =>
        path === snapshotPath("/w/a")
          ? SNAPSHOT(3000)
          : path === snapshotPath("/w/b")
            ? SNAPSHOT(3001, "other")
            : null,
    });
    // Both projects run in this tab: the kernel names the port each one listens on.
    bridge.emit("project-ready", { dir: "/w/a", port: 3000 });
    bridge.emit("project-ready", { dir: "/w/b", port: 3001 });
    await flushAsync();
    link.dispatch({ type: "vv-session-ask", id: "a", port: 3000, path: "/" });
    link.dispatch({ type: "vv-session-ask", id: "b", port: 3001, path: "/" });
    await flushAsync();
    expect(link.sent).toContainEqual({ type: "vv-session-reply", id: "a", header: "sid=abc" });
    expect(link.sent).toContainEqual({ type: "vv-session-reply", id: "b", header: "sid=other" });
    // A cookie from one project never reaches the other's port.
    link.dispatch({ type: "vv-session-set", port: 3001, path: "/", lines: ["sid=moved; Path=/"] });
    link.dispatch({ type: "vv-session-ask", id: "c", port: 3000, path: "/" });
    await flushAsync();
    expect(link.sent).toContainEqual({ type: "vv-session-reply", id: "c", header: "sid=abc" });
    expect(host.getSnapshot().workspaceFolders).toHaveLength(2);
  });

  it("answers an unknown port with nothing once a tab hosts several projects", async () => {
    const { link } = setup({ roots: ["/w/a", "/w/b"], read: () => SNAPSHOT(3000) });
    await flushAsync();
    link.dispatch({ type: "vv-session-ask", id: "a1", port: 9999, path: "/" });
    await flushAsync();
    expect(link.sent).toEqual([{ type: "vv-session-reply", id: "a1", header: "" }]);
  });

  it("stops answering once the page is disposed", async () => {
    const { link, dispose } = setup({ read: () => SNAPSHOT(3000) });
    await flushAsync();
    dispose();
    expect(link.listeners.size).toBe(0);
    link.dispatch({ type: "vv-session-ask", id: "a1", port: 3000, path: "/" });
    await flushAsync();
    expect(link.sent).toEqual([]);
  });
});
