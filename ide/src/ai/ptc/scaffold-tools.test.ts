import { describe, expect, it } from "vitest";

import type { ChatWrites } from "../chat-writes";
import type { PatchValidationHost } from "../patch-validation";
import { isPtcToolError, type PtcJson } from "./protocol";
import { scaffoldFixture } from "../scaffold/scaffold-fixtures";
import { createToolRouter } from "./tools";

function router(host: PatchValidationHost & { writes?: ChatWrites }) {
  return createToolRouter(host);
}

const WRITE_FREE: PatchValidationHost = {
  files: () => [],
  read: async () => "",
  manifestBase: () => null,
  analyze: async () => {
    throw new Error("not analyzed");
  },
};

async function refusal(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (isPtcToolError(error)) return error;
    throw error;
  }
  throw new Error("expected the call to be refused");
}

function names(host: PatchValidationHost & { writes?: ChatWrites }): string[] {
  return router(host)
    .specs()
    .map((spec) => spec.name);
}

describe("scaffold advertisement", () => {
  it("exists only with the write engine, and always with it", () => {
    expect(names(WRITE_FREE)).not.toContain("scaffold");
    const fixture = scaffoldFixture();
    expect(names(fixture.host)).toContain("scaffold");
    const spec = router(fixture.host)
      .specs()
      .find((entry) => entry.name === "scaffold");
    expect(spec?.signature).toContain("route");
    expect(spec?.signature).toContain("page");
  });
});

describe("scaffold tool", () => {
  it("scaffolds a route through the router and writes it", async () => {
    const fixture = scaffoldFixture();
    const result = (await router(fixture.host).execute(
      {
        name: "scaffold",
        args: {
          kind: "route",
          method: "get",
          path: "/api/todos",
          table: "todos",
          permission: ["todos:read"],
        },
      },
      {},
    )) as { ok: boolean; files: { path: string }[] };
    expect(result.ok).toBe(true);
    expect(result.files[0]?.path).toBe("server/routes/api/todos/index.get.ts");
    expect(fixture.read("server/routes/api/todos/index.get.ts")).toContain(
      "defineAuthorizedHandler",
    );
  });

  it("scaffolds a page through the router", async () => {
    const fixture = scaffoldFixture();
    const result = (await router(fixture.host).execute(
      { name: "scaffold", args: { kind: "page", path: "/inbox", title: "Inbox" } },
      {},
    )) as { ok: boolean; keys: string[] };
    expect(result.ok).toBe(true);
    expect(result.keys).toContain("pages.inbox.title");
    expect(fixture.read("src/pages/inbox.tsx")).toContain("export function InboxPage");
  });

  it("returns a refusal as data, not as a thrown capability error", async () => {
    const fixture = scaffoldFixture();
    const result = (await router(fixture.host).execute(
      {
        name: "scaffold",
        args: { kind: "route", method: "GET", path: "/api/x", table: "unicorns", permission: [] },
      },
      {},
    )) as PtcJson as { ok: boolean; refused: string; message: string };
    expect(result.ok).toBe(false);
    expect(result.refused).toBe("unknown-table");
    expect(result.message).toContain("todos");
  });

  it("refuses malformed arguments with the signature", async () => {
    const fixture = scaffoldFixture();
    const execute = (args: unknown) => router(fixture.host).execute({ name: "scaffold", args }, {});
    expect((await refusal(execute(null))).message).toContain("scaffold");
    expect((await refusal(execute({ kind: "screen", path: "/x" }))).message).toContain("route");
    expect(
      (await refusal(execute({ kind: "route", method: "OPTIONS", path: "/api/x" }))).message,
    ).toContain("GET");
    expect(
      (await refusal(execute({ kind: "route", method: "GET", path: "/api/x", table: "todos" })))
        .message,
    ).toContain("permission");
  });
});
