import { describe, expect, it } from "vitest";
import { pinChangingInstall } from "./pin-install";

describe("pinChangingInstall", () => {
  it("revalidates packuments on the install that follows a version change", () => {
    expect(pinChangingInstall("npm install")).toBe("npm install --no-prefer-offline");
    expect(pinChangingInstall("npm ci")).toBe("npm ci --no-prefer-offline");
  });

  it("leaves another package manager's command alone", () => {
    expect(pinChangingInstall("pnpm install")).toBe("pnpm install");
    expect(pinChangingInstall("yarn")).toBe("yarn");
    expect(pinChangingInstall("bun install")).toBe("bun install");
  });

  it("does not append the flag twice", () => {
    const once = pinChangingInstall("npm install");
    expect(pinChangingInstall(once)).toBe(once);
  });
});
