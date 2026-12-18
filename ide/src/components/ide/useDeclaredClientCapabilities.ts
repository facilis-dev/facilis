// The client capabilities declared in facilis.config.ts, read from the analyzer facts (the
// one fact set the build gate and the security-surface export also consume). Recomputed after
// a project change when the config text differs, so a config edit refreshes the preview
// iframe's allow attribute without re-analyzing on every unrelated save. Analyses are
// single-flight per config text so a burst of writes cannot queue redundant analyzer runs.

import { useEffect, useRef, useState } from "react";
import type { ClientCapabilityKind } from "@facilis.dev/core/client";
import { loadProjectAnalysis } from "@/facilis/analyze-client";
import type { ProjectAnalysisResult } from "@/facilis/project-analysis";
import type { IdeController } from "@/vv/controller";

const EMPTY: readonly ClientCapabilityKind[] = Object.freeze([]);

/** The declared capability kinds from one analysis result; failures declare nothing. */
export function declaredClientCapabilityKinds(
  result: ProjectAnalysisResult,
): readonly ClientCapabilityKind[] {
  if (!result.ok) return EMPTY;
  return result.analysis.surface.client.declared.map((entry) => entry.kind);
}

export function useDeclaredClientCapabilities(
  c: IdeController,
  files: readonly string[],
  root: string | null,
): readonly ClientCapabilityKind[] {
  const [kinds, setKinds] = useState<readonly ClientCapabilityKind[]>(EMPTY);
  const activeRoot = useRef<string | null>(null);
  const last = useRef<{ root: string; text: string } | null>(null);
  const inFlight = useRef<{ key: string; result: Promise<ProjectAnalysisResult> } | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    if (activeRoot.current !== root) {
      activeRoot.current = root;
      last.current = null;
      inFlight.current = null;
      setKinds(EMPTY);
    }
    if (root === null) return;
    const configPath = root === "/" ? "/facilis.config.ts" : root + "/facilis.config.ts";
    // Wait for the index to carry the config: before that the project is mid-copy and an
    // analysis would only see a partial project (and a project without a config declares
    // nothing, so the previous root's list must not linger).
    if (!files.includes(configPath)) {
      last.current = null;
      inFlight.current = null;
      setKinds(EMPTY);
      return;
    }
    let cancelled = false;
    const live = (): boolean => !cancelled && current === generation.current;
    void (async () => {
      const text = await c.readFileText(configPath);
      if (!live()) return;
      if (last.current !== null && last.current.root === root && last.current.text === text) return;
      const key = root + "\n" + text;
      if (inFlight.current === null || inFlight.current.key !== key) {
        inFlight.current = { key, result: loadProjectAnalysis(c) };
      }
      const request = inFlight.current;
      const result = await request.result;
      if (!live()) return;
      if (inFlight.current === request) inFlight.current = null;
      if (!result.ok) {
        last.current = null;
        setKinds(EMPTY);
        return;
      }
      last.current = { root, text };
      setKinds(declaredClientCapabilityKinds(result));
    })().catch(() => {
      if (!live()) return;
      inFlight.current = null;
      last.current = null;
      setKinds(EMPTY);
    });
    return () => {
      cancelled = true;
    };
  }, [c, root, files]);
  return kinds;
}
