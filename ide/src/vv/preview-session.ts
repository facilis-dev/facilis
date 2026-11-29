// The Preview panel: a multi-tab mini browser over the in-VM dev servers.
// Split out of controller.ts (D-019); the controller owns the snapshot, the
// project/port bookkeeping and the status bar this session reports to.

import { toast } from "sonner";
import { t as translate } from "@/i18n";
import type { KernelBridge } from "./kernel";
import { markBoot } from "./boot-marks";
import { PreviewCdp } from "./preview-cdp";
import { openPreviewWindow, pickExternalPort } from "./preview-popout";
import { closedOtherTabs, closedTab, closedTabsToRight, previewTabForPort } from "./preview-tabs";
import { parsePreviewAddress, previewPathSuffix, previewSrcFor } from "./preview-url";
import { PreviewDevtools } from "./preview-devtools";
import { PreviewRecovery, previewFrameIsBlank } from "./preview-recovery";

// One browser tab in the Preview panel.
export interface PreviewTab {
  id: string;
  url: string; // editable address-bar text (what the user sees / types)
  port: number | null; // the in-VM dev-server port this tab mirrors (null = empty tab)
  path: string; // the request path within the dev server (starts with "/")
  nonce: number; // per-tab reload counter (bump to force the iframe to reload)
  title?: string; // the running app's real document.title (reported by the preview)
}

/** The slice of the IDE snapshot the Preview panel owns. */
export interface PreviewState {
  tabs: PreviewTab[];
  activeId: string | null;
  devtoolsOpen: boolean;
  devtoolsNonce: number;
}

/** What the preview needs from the controller. */
export interface PreviewHost {
  state(): PreviewState;
  /** Apply a partial change to the fields above (+ the panel's collapsed flag,
   *  which a newly opened tab un-hides). */
  update(patch: {
    tabs?: PreviewTab[];
    activeId?: string | null;
    devtoolsOpen?: boolean;
    devtoolsNonce?: number;
    previewCollapsed?: boolean;
  }): void;
  /** Ports that serve UNDER /preview/<port>/ (keep-prefix templates). */
  keepPrefixPorts(): number[];
  activeFolderPort(root: string): number | null; // the folder's running app, if up
  /** A transient status-bar message. */
  status(text: string): void;
  /** The app painted: stop narrating the run. */
  endRunPhase(): void;
}

export class PreviewSession {
  readonly devtools: PreviewDevtools;
  /** Programmatic CDP against the running preview (D-111): the AI tools drive the app. */
  readonly cdp: PreviewCdp;
  private readonly bridge: KernelBridge;
  private readonly host: PreviewHost;
  private frames = new Map<string, HTMLIFrameElement>(); // preview tab id -> iframe
  private readonly recovery: PreviewRecovery;
  private seq = 0;

  constructor(bridge: KernelBridge, host: PreviewHost) {
    this.bridge = bridge;
    this.host = host;
    this.cdp = new PreviewCdp({
      active: () => this.activePreviewTab(),
      frame: (tabId) => this.frames.get(tabId),
    });
    this.devtools = new PreviewDevtools(bridge, host, this);
    // A restart reload that never commits is retried on a bounded backoff (#248).
    this.recovery = new PreviewRecovery((tabId) => this.retryPreviewTab(tabId));
  }

  /** The tab the preview tools and DevTools follow: the active one, else the first with a port. */
  activePreviewTab(): PreviewTab | null {
    const active = this.state.tabs.find((tab) => tab.id === this.state.activeId);
    if (active !== undefined && active.port !== null) return active;
    return this.state.tabs.find((tab) => tab.port !== null) ?? null;
  }

  /** Navigate the preview to a project route (D-111): a full reload on the new path. */
  navigatePreviewPath(id: string, path: string): void {
    const tab = this.state.tabs.find((entry) => entry.id === id);
    if (tab === undefined || tab.port === null || !path.startsWith("/")) return;
    this.setTab(id, { path, nonce: tab.nonce + 1, title: "" });
  }

  /** The DevTools relay hands every preview CDP target message to the programmatic client. */
  onCdpTarget(tabId: string, data: unknown): void {
    this.cdp.dispatch(tabId, data);
  }

  private get state(): PreviewState {
    return this.host.state();
  }

  /** A preview iframe finished (re)loading: paint mark, address bar, DevTools, CDP session. */
  onPreviewFrameLoad(id: string) {
    this.recovery.noteLoad(id, previewFrameIsBlank(this.frames.get(id)));
    this.cdp.onFrameLoad(id);
    this.devtools.onPreviewFrameLoad(id);
  }

  /** The iframe a tab is mounted in (the DevTools relay posts into it). */
  frameFor(tabId: string): HTMLIFrameElement | undefined {
    return this.frames.get(tabId);
  }

  /** Update a tab's displayed title (reported by the preview document). */
  setTabTitle(id: string, title: string) {
    this.setTab(id, { title });
  }

  // Route a kernel -> preview ws/SSE frame to every iframe bound to a dev server and
  // to any pop-out: COOP severs those handles, so the Service Worker(s) broadcast to
  // them and each shim keeps only the connIds it owns. A pop-out may be same-origin or
  // on the preview origin, so the bridge relays to both transports.
  relayFrame(payload: object) {
    for (const t of this.state.tabs) {
      if (t.port != null) this.frames.get(t.id)?.contentWindow?.postMessage(payload, "*");
    }
    this.bridge.broadcastToPreviewSWs(payload);
  }

  setPreviewFrame(id: string, el: HTMLIFrameElement | null) {
    if (el) {
      this.frames.set(id, el);
    } else {
      this.frames.delete(id);
      this.cdp.forget(id);
      this.recovery.disarm(id); // the frame is gone: nothing left to watch
    }
  }
  // The iframe URL for a tab (pure, preview-url.ts).
  previewSrc(tab: PreviewTab): string {
    return previewSrcFor(this.bridge, tab);
  }
  private setTab(id: string, patch: Partial<PreviewTab>) {
    this.host.update({
      tabs: this.state.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  }

  /** A demo/project dev server came up: mirror it in a preview tab. */
  pointPreview(port: number) {
    markBoot("preview-open");
    const existing = this.state.tabs.find((t) => t.port === port);
    if (existing) {
      this.setTab(existing.id, { nonce: existing.nonce + 1, title: "" });
      this.host.update({ activeId: existing.id });
      return;
    }
    // Reveal the preview the way spawning a terminal reveals the bottom panel: this is the one
    // path that can add a tab while the panel is hidden, and a dev server coming up with nothing
    // to show for it is a dead end. A tab already waiting for a server is bound, not duplicated.
    const next = previewTabForPort(this.state.tabs, port, () => "pv" + ++this.seq);
    this.host.update({ tabs: next.tabs, activeId: next.activeId, previewCollapsed: false });
  }

  /** Reload every tab mirroring `port` (a dev server restarted). */
  reloadPort(port: number) {
    for (const tab of this.state.tabs) {
      if (tab.port !== port) continue;
      this.reloadPreviewTab(tab.id);
      this.recovery.arm(tab.id, () => previewFrameIsBlank(this.frames.get(tab.id)));
    }
  }

  // Push the in-VM ports that serve UNDER /preview/<port>/ (keep-prefix templates) so
  // the SW does not strip the prefix; the controller recomputes it on every start/stop.
  syncKeepPrefixPorts() {
    this.bridge.setKeepPrefixPorts(this.host.keepPrefixPorts());
  }

  /** Open a tab on an address and in-server path; returns the new id. */
  addPreviewTab(url = "", path = "/"): string {
    const id = "pv" + ++this.seq;
    const tab: PreviewTab = { id, url, port: null, path, nonce: 1 };
    this.host.update({ tabs: [...this.state.tabs, tab], activeId: id });
    return id;
  }
  activatePreviewTab(id: string) {
    this.host.update({ activeId: id });
  }
  // Live edits to the address-bar text (does not navigate — Enter does that).
  setPreviewUrl(id: string, url: string) {
    this.setTab(id, { url });
  }

  // Navigate a tab to a typed address (parsing in preview-url.ts).
  navigatePreview(id: string, input: string) {
    const tab = this.state.tabs.find((t) => t.id === id);
    if (!tab) return;
    const parsed = parsePreviewAddress(tab.port, input);
    if ("error" in parsed) {
      toast.error(parsed.error);
      return;
    }
    this.setTab(id, { ...parsed.address, nonce: tab.nonce + 1, title: "" });
  }
  reloadPreviewTab(id: string) {
    const t = this.state.tabs.find((x) => x.id === id);
    if (!t) return;
    // Reload the *current* in-app location natively (keeps the SPA route + re-runs
    // the SW HTML injection). Fall back to a src cache-bust if the frame is gone.
    const frame = this.frames.get(id);
    // A frame parked on a placeholder document has no app location to reload, and
    // reloading about:blank is the "Reload does not recover it" bug (#248): re-issue
    // the preview URL by bumping the nonce instead.
    if (t.port != null && frame?.contentWindow && !previewFrameIsBlank(frame)) {
      try {
        frame.contentWindow.location.reload();
        return;
      } catch {
        /* cross-origin / detached — fall through to the src bump */
      }
    }
    this.setTab(id, { nonce: t.nonce + 1 });
  }
  reloadPreview() {
    if (this.state.activeId) this.reloadPreviewTab(this.state.activeId);
  }
  // Re-issue a restart reload stuck on a placeholder document (#248).
  private retryPreviewTab(id: string) {
    this.host.status(translate("preview.reconnecting"));
    this.reloadPreviewTab(id);
  }
  previewBack(id: string) {
    try {
      this.frames.get(id)?.contentWindow?.history.back();
    } catch {
      /* cross-origin */
    }
  }
  previewForward(id: string) {
    try {
      this.frames.get(id)?.contentWindow?.history.forward();
    } catch {
      /* cross-origin */
    }
  }
  /** False when the tab has no port or the browser blocked the pop-up. */
  openPreviewExternal(id: string): boolean {
    const tab = this.state.tabs.find((entry) => entry.id === id);
    return tab?.port != null ? openPreviewWindow(this.bridge, tab.port) : false;
  }

  openExternalPreview(port: number): boolean {
    return openPreviewWindow(this.bridge, port);
  }

  externalPreviewPort(root: string | null, ports: readonly { port: number }[]): number | null {
    const folder = root === null ? null : this.host.activeFolderPort(root);
    return pickExternalPort(folder, this.activePreviewTab()?.port ?? null, ports);
  }

  closePreviewTab(id: string) {
    const update = closedTab(this.state.tabs, this.state.activeId, id);
    if (update === null) return;
    this.frames.delete(id);
    this.host.update(update);
  }
  /** Close every tab mirroring `port`: its dev server went with the project that owned it. */
  closePortTabs(port: number) {
    for (const tab of this.state.tabs) if (tab.port === port) this.closePreviewTab(tab.id);
  }
  closeOtherPreviewTabs(id: string) {
    this.host.update(closedOtherTabs(this.state.tabs, id));
  }
  closePreviewTabsToRight(id: string) {
    const update = closedTabsToRight(this.state.tabs, this.state.activeId, id);
    if (update !== null) this.host.update(update);
  }
  closeAllPreviewTabs() {
    for (const tab of this.state.tabs) this.cdp.forget(tab.id);
    this.frames.clear();
    this.devtools.reset();
    this.host.update({ tabs: [], activeId: null, devtoolsOpen: false });
  }

  tabIdForSource(src: MessageEventSource | null): string | null {
    if (!src) return null;
    for (const [id, el] of this.frames) if (el.contentWindow === src) return id;
    return null;
  }

  // Update a tab's displayed address from an in-app navigation. Display only — it
  // must NOT touch `path` (which drives previewSrc), or React would reload the
  // iframe on every SPA route change (a navigation loop).
  syncTabLocation(id: string, href: string) {
    const tab = this.state.tabs.find((t) => t.id === id);
    if (!tab || tab.port == null) return;
    // Strip the /preview/<port>/ prefix, the cache-bust and the kernel token (preview-url.ts).
    this.setTab(id, { url: `localhost:${tab.port}${previewPathSuffix(href)}` });
  }
}
