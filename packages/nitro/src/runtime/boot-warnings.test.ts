import { describe, expect, it, vi } from "vitest";

import { createLoggedWarnings } from "./boot-warnings.ts";
import type { LoggingRuntime } from "./logging/runtime.ts";

describe("createLoggedWarnings", () => {
  it("logs the initial and every later warning exactly once", () => {
    const warn = vi.fn();
    const logging = {
      logger: () => ({ debug: vi.fn(), info: vi.fn(), warn, error: vi.fn(), audit: vi.fn() }),
    } as unknown as LoggingRuntime;
    const warnings = createLoggedWarnings(
      logging,
      [{ code: "boot_one", message: "first" }],
      [{ code: "logging_env_invalid", message: "bad env" }],
    );
    expect(warnings.map((entry) => entry.code)).toEqual(["boot_one", "logging_env_invalid"]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenNthCalledWith(1, "first", { code: "boot_one" });

    warnings.push({ code: "runtime_one", message: "later" });
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenNthCalledWith(3, "later", { code: "runtime_one" });
  });
});
