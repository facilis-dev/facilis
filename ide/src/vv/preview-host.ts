// The Preview panel's window onto the controller, split out of controller.ts (D-019) so the
// controller stays inside the file-length ratchet: the snapshot slice the panel reads, the
// patch mapping back into the snapshot and the running-project lookups it needs.

import type { IdeSnapshot } from "./controller";
import type { PreviewHost } from "./preview-session";

/** Ports whose project keeps the /preview/<port>/ prefix (preview-proxy contract). */
export function keepPrefixPreviewPorts(
  running: ReadonlyMap<string, { port: number | null }>,
  manifests: ReadonlyMap<string, { keepPreviewPrefix?: boolean }>,
): number[] {
  const ports: number[] = [];
  for (const [dir, run] of running) {
    if (run.port != null && manifests.get(dir)?.keepPreviewPrefix) ports.push(run.port);
  }
  return ports;
}

export interface PreviewHostContext {
  /** The controller's live snapshot (read on every call, never a copy). */
  snapshot(): IdeSnapshot;
  set(patch: Partial<IdeSnapshot>): void;
  activeFolderPort(root: string): number | null;
  keepPrefixPorts(): number[];
  status(text: string): void;
  endRunPhase(): void;
}

export function createPreviewHost(context: PreviewHostContext): PreviewHost {
  return {
    state() {
      const snap = context.snapshot();
      return {
        tabs: snap.previewTabs,
        activeId: snap.activePreviewId,
        devtoolsOpen: snap.devtoolsOpen,
        devtoolsNonce: snap.devtoolsNonce,
      };
    },
    update(patch) {
      const next: Partial<IdeSnapshot> = {};
      if (patch.tabs !== undefined) next.previewTabs = patch.tabs;
      if (patch.activeId !== undefined) next.activePreviewId = patch.activeId;
      if (patch.devtoolsOpen !== undefined) next.devtoolsOpen = patch.devtoolsOpen;
      if (patch.devtoolsNonce !== undefined) next.devtoolsNonce = patch.devtoolsNonce;
      if (patch.previewCollapsed !== undefined) next.previewCollapsed = patch.previewCollapsed;
      context.set(next);
    },
    activeFolderPort: (root) => context.activeFolderPort(root),
    keepPrefixPorts: () => context.keepPrefixPorts(),
    status: (text) => context.status(text),
    endRunPhase: () => context.endRunPhase(),
  };
}
