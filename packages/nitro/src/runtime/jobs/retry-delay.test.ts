import { describe, expect, it } from "vitest";

import { retryDelay } from "./retry-delay.ts";

const config = { retryDelayMs: 1000, retryMaxDelayMs: 300_000 };
/** random() = 1 lands on the ceiling, which is what makes the sequence readable below. */
const AT_CEILING = (): number => 1;

describe("retryDelay", () => {
  it("doubles the ceiling from the base per attempt", () => {
    expect(retryDelay(config, 1, AT_CEILING)).toBe(1000);
    expect(retryDelay(config, 2, AT_CEILING)).toBe(2000);
    expect(retryDelay(config, 3, AT_CEILING)).toBe(4000);
  });

  it("stops doubling at retryMaxDelayMs", () => {
    const capped = { retryDelayMs: 1000, retryMaxDelayMs: 5000 };
    expect(retryDelay(capped, 3, () => 1)).toBe(4000);
    expect(retryDelay(capped, 4, () => 1)).toBe(5000);
    // A huge attempt count saturates instead of overflowing into Infinity.
    expect(retryDelay(capped, 2000, () => 1)).toBe(5000);
  });

  it("keeps equal jitter inside the half ceilings for random 0 and 1", () => {
    expect(retryDelay(config, 1, () => 0)).toBe(500);
    expect(retryDelay(config, 1, () => 1)).toBe(1000);
    expect(retryDelay(config, 2, () => 0)).toBe(1000);
    expect(retryDelay(config, 2, () => 1)).toBe(2000);
    // A mid-range draw stays within [ceiling / 2, ceiling] and is floored to whole ms.
    expect(retryDelay(config, 2, () => 0.5)).toBe(1500);
    expect(retryDelay(config, 2, () => 0.123456)).toBe(1123);
  });

  it("never returns a delay below 1 ms", () => {
    const zero = { retryDelayMs: 0, retryMaxDelayMs: 300_000 };
    expect(retryDelay(zero, 1, () => 0)).toBe(1);
    const tiny = { retryDelayMs: 1, retryMaxDelayMs: 1 };
    expect(retryDelay(tiny, 1, () => 0)).toBe(1);
  });
});
