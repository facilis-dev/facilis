// #265 (D-231): what the preview tools may assume about a project's dev server.
//
// The IDE already narrates a run, so this needs no bookkeeping of its own: a preview tab bound
// to a port means the app served in this tab at least once (the panel keeps the tab until the
// next Run), the run phase means Run is between install and the first paint, and `runFailed`
// means the attempt died before a port. A parked Run prompt is a fact the caller supplies: the
// D-198 framework gate and the phone consent store live outside the snapshot.
//
// Pure on purpose: every branch is a decision the preview tools take, so every branch is
// unit-tested without a browser, a kernel or the controller.

export type DevServerPhase = "never-started" | "starting" | "stopped" | "failed";

/** A prompt that opened instead of starting the dev server. */
export type ParkedRun = "framework-gate" | "consent";

export interface DevServerStatus {
  phase: DevServerPhase;
  /** The cause when there is no server: the model reads it before deciding what to do. */
  detail: string | null;
}

export interface DevServerFacts {
  /** One entry per dev server the preview panel has mirrored in this tab. */
  previewTabs: readonly { port: number | null }[];
  runPhase: { rootPath: string } | null;
  runFailed: boolean;
  parkedRun: ParkedRun | null;
}

const PARKED_DETAIL: Record<ParkedRun, string> = {
  "framework-gate":
    "the project's framework packages are below this build's minimum: the update decision is pending",
  consent: "this device asks before it starts a dev server: confirm the Run, then retry",
};

export function devServerStatus(root: string, facts: DevServerFacts): DevServerStatus {
  if (facts.runPhase?.rootPath === root) return { phase: "starting", detail: null };
  if (facts.parkedRun !== null) return { phase: "failed", detail: PARKED_DETAIL[facts.parkedRun] };
  if (facts.runFailed) {
    return { phase: "failed", detail: "the last run died before the dev server bound a port" };
  }
  if (facts.previewTabs.some((tab) => tab.port !== null)) {
    return { phase: "stopped", detail: "it served earlier in this tab and is not running now" };
  }
  return { phase: "never-started", detail: null };
}
