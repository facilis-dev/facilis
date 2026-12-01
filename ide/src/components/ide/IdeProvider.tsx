import { useEffect, type ReactNode } from "react";
import { installFacilisDevHandle } from "@/facilis/dev-handle";
import { installProjectTabs } from "@/vv/project-tabs";
import { installSessionSnapshots } from "@/vv/session-snapshots";
import { installVfsFlush } from "@/vv/vfs-flush";
import { IdeContext, getController } from "./useIde";

export function IdeProvider({ children }: { children: ReactNode }) {
  const controller = getController();
  useEffect(() => {
    controller.start();
    const disposeFlush = installVfsFlush(controller.bridge);
    // The app's session survives a kernel restart: the snapshot the preview SW replays
    // (D-20261129-a-projects-app-session-survives-a-kernel-restart, issue #250).
    const disposeSessions = installSessionSnapshots(controller);
    // One project per browser tab: ?project= bootstrap + the cross-tab claim guard.
    const disposeProjectTabs = installProjectTabs(controller);
    // Dev-only handles for debugging + headless parity tests.
    if (import.meta.env.DEV) {
      (window as unknown as { __ide: unknown }).__ide = controller;
      installFacilisDevHandle(controller);
    }
    return () => {
      disposeProjectTabs();
      disposeSessions();
      disposeFlush();
    };
  }, [controller]);
  return <IdeContext.Provider value={controller}>{children}</IdeContext.Provider>;
}
