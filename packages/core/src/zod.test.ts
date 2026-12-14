import { describe, expect, it } from "vitest";

import { z as upstream } from "zod";

import { z } from "./zod.ts";

describe("@facilis.dev/core/zod", () => {
  it("is the same module instance as the package's own zod dependency", () => {
    expect(z).toBe(upstream);
  });

  it("validates a project schema", () => {
    const schema = z.object({ title: z.string().min(1) });
    expect(schema.safeParse({ title: "ok" }).success).toBe(true);
    expect(schema.safeParse({ title: "" }).success).toBe(false);
  });
});
