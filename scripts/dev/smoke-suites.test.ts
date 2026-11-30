import { describe, expect, it } from "vitest";

import {
  DEFAULT_SUITE_BUDGETS,
  parseSuiteList,
  resolveSuites,
  runSuite,
  suiteBudget,
} from "./smoke-suites.mjs";

describe("parseSuiteList", () => {
  it("splits, trims and drops empty entries", () => {
    expect(parseSuiteList("chat, panels ,,write")).toEqual(["chat", "panels", "write"]);
    expect(parseSuiteList("")).toEqual([]);
    expect(parseSuiteList(undefined)).toEqual([]);
  });
});

describe("resolveSuites", () => {
  it("runs every suite in canonical order by default", () => {
    expect(resolveSuites({ only: [], skip: [] })).toEqual([
      "facilis",
      "localPackages",
      "intellisense",
      "write",
      "devState",
      "chat",
      "panels",
      "keyboard",
      "tour",
      "delete",
      "mobile",
    ]);
  });

  it("pulls in the dependencies a selected suite asserts against", () => {
    expect(resolveSuites({ only: ["panels"] })).toEqual(["facilis", "write", "panels"]);
    expect(resolveSuites({ only: ["devState"] })).toEqual(["facilis", "write", "devState"]);
    expect(resolveSuites({ only: ["write"] })).toEqual(["facilis", "write"]);
    expect(resolveSuites({ only: ["chat"] })).toEqual(["chat"]);
  });

  it("refuses an unknown suite or a skip that removes a dependency", () => {
    expect(() => resolveSuites({ only: ["nope"] })).toThrow(/unknown smoke suite "nope"/);
    expect(() => resolveSuites({ skip: ["facilis"] })).toThrow(/requires "facilis"/);
  });
});

describe("suiteBudget", () => {
  it("uses the default unless an env override is a positive number", () => {
    expect(suiteBudget("chat", {})).toBe(DEFAULT_SUITE_BUDGETS.chat);
    expect(suiteBudget("chat", { SMOKE_SUITE_CHAT_TIMEOUT_MS: "1234" })).toBe(1234);
    expect(suiteBudget("chat", { SMOKE_SUITE_CHAT_TIMEOUT_MS: "nonsense" })).toBe(
      DEFAULT_SUITE_BUDGETS.chat,
    );
  });
});

describe("runSuite", () => {
  it("returns the suite value", async () => {
    const outcome = await runSuite("ok", 1_000, async () => 42, { log: () => {} });
    expect(outcome).toMatchObject({ name: "ok", ok: true, value: 42 });
  });

  it("fails a wedged suite at its budget instead of hanging the run", async () => {
    const outcome = await runSuite("slow", 25, () => new Promise(() => {}), {
      log: () => {},
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.timedOut).toBe(true);
  });

  it("reports a thrown error as a failed suite", async () => {
    const outcome = await runSuite(
      "boom",
      1_000,
      async () => {
        throw new Error("kaboom");
      },
      { log: () => {} },
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.error?.message).toBe("kaboom");
  });
});
