import { describe, expect, it } from "vitest";
import type { ProjectAnalysisResult } from "@/facilis/project-analysis";
import { permissionsAllow } from "@/vv/preview-permissions";
import { declaredClientCapabilityKinds } from "./useDeclaredClientCapabilities";

function result(declared: readonly { kind: string }[]): ProjectAnalysisResult {
  return {
    ok: true,
    layoutHints: [],
    analysis: { surface: { client: { declared } } },
  } as unknown as ProjectAnalysisResult;
}

describe("declaredClientCapabilityKinds", () => {
  it("turns the analyzer's declared facts into the iframe allow value", () => {
    const kinds = declaredClientCapabilityKinds(
      result([{ kind: "camera" }, { kind: "microphone" }]),
    );
    const allow = permissionsAllow(kinds);
    expect(allow).toBe("camera; microphone");
    expect(allow).not.toContain("geolocation");
  });

  it("declares nothing when the analysis failed", () => {
    expect(declaredClientCapabilityKinds({ ok: false, error: "boom" })).toEqual([]);
    expect(
      permissionsAllow(declaredClientCapabilityKinds({ ok: false, error: "boom" })),
    ).toBeUndefined();
  });
});
