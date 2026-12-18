import { afterEach, describe, expect, it, vi } from "vitest";
import { permissionsAllow } from "./preview-permissions";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("preview iframe allow attribute (D-20261206, #310)", () => {
  it("maps every v1 kind to its allow token", () => {
    const cases = [
      ["camera", "camera"],
      ["microphone", "microphone"],
      ["geolocation", "geolocation"],
      ["notifications", "notifications"],
      ["clipboard-read", "clipboard-read"],
      ["clipboard-write", "clipboard-write"],
    ] as const;
    for (const [kind, token] of cases) {
      expect(permissionsAllow([kind])).toBe(token);
    }
  });

  it("joins declared kinds in order and collapses duplicates", () => {
    expect(permissionsAllow(["camera", "microphone", "camera"])).toBe("camera; microphone");
  });

  it("drops and logs unknown kinds", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(permissionsAllow(["camera", "midi", "constructor"])).toBe("camera");
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toContain("midi");
  });

  it("produces no allow attribute for an empty or entirely unknown list", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(permissionsAllow([])).toBeUndefined();
    expect(permissionsAllow(["display-capture"])).toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it("lists declared capabilities and never an undeclared one", () => {
    const allow = permissionsAllow(["camera"]);
    expect(allow).toBe("camera");
    expect(allow).not.toContain("microphone");
    expect(allow).not.toContain("geolocation");
    expect(allow).not.toContain("clipboard");
  });
});
