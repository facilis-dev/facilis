import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KernelBridge } from "./kernel";
import type { PreviewHost, PreviewState, PreviewTab } from "./preview-session";
import { PreviewDevtools } from "./preview-devtools";

// onPreviewFrameLoad records a boot mark, which writes window.__vvBoot: the node test
// environment has no window, so a bare object stands in for the sink.
beforeEach(() => {
  vi.stubGlobal("window", { __vvBoot: [] });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const tab: PreviewTab = { id: "pv1", url: "", port: 3000, path: "/bills", nonce: 1 };

function makeDevtools(location: { protocol: string; pathname: string; search: string } | "throws") {
  let state: PreviewState = {
    tabs: [tab],
    activeId: tab.id,
    devtoolsOpen: false,
    devtoolsNonce: 0,
  };
  const host: PreviewHost = {
    state: () => state,
    update: (patch) => {
      state = { ...state, ...patch };
    },
    keepPrefixPorts: () => [],
    activeFolderPort: () => null,
    status: () => undefined,
    endRunPhase: () => undefined,
  };
  const frame =
    location === "throws"
      ? {
          get contentWindow(): never {
            throw new Error("SecurityError");
          },
        }
      : { contentWindow: { location } };
  const synced: string[] = [];
  const devtools = new PreviewDevtools({ mode: "same-origin" } as unknown as KernelBridge, host, {
    frameFor: () => frame as unknown as HTMLIFrameElement,
    tabIdForSource: () => null,
    syncTabLocation: (id, href) => synced.push(id + " " + href),
    setTabTitle: () => undefined,
    onCdpTarget: () => undefined,
  });
  return { devtools, synced };
}

describe("PreviewDevtools.onPreviewFrameLoad", () => {
  it("does not put the about:blank placeholder in the address bar (#248)", () => {
    const { devtools, synced } = makeDevtools({
      protocol: "about:",
      pathname: "blank",
      search: "",
    });
    devtools.onPreviewFrameLoad("pv1");
    expect(synced).toEqual([]);
  });

  it("syncs the app's own path and query", () => {
    const { devtools, synced } = makeDevtools({
      protocol: "http:",
      pathname: "/bills",
      search: "?tab=open",
    });
    devtools.onPreviewFrameLoad("pv1");
    expect(synced).toEqual(["pv1 /bills?tab=open"]);
  });

  it("keeps the address bar when a cross-origin preview throws on read", () => {
    const { devtools, synced } = makeDevtools("throws");
    expect(() => devtools.onPreviewFrameLoad("pv1")).not.toThrow();
    expect(synced).toEqual([]);
  });
});
