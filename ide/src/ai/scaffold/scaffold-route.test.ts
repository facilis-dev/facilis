import { describe, expect, it } from "vitest";

import type { FilePatch } from "@facilis.dev/ai";

import { validatePatchesWithHost } from "../patch-validation";
import { scaffoldRoute } from "./scaffold";
import { scaffoldFixture, type ScaffoldFixture } from "./scaffold-fixtures";
import { planRoute, routeTarget, type ScaffoldMethod } from "./scaffold-route";

const GET = { method: "GET" as ScaffoldMethod, path: "/api/todos", permission: ["todos:read"] };

function deps(fixture: ScaffoldFixture) {
  return { host: fixture.host, analysis: fixture.facts };
}

/** Validate the scaffolded file once more, the way a later turn would. */
async function findingsOf(fixture: ScaffoldFixture, path: string) {
  const patch: FilePatch = { path, action: "update", content: fixture.read(path) };
  return (await validatePatchesWithHost([patch], fixture.host)).validation;
}

describe("routeTarget", () => {
  it("derives the router file for a collection and for a record", () => {
    const collection = routeTarget("/api/todos", "GET");
    expect(collection.ok && collection.value.filePath).toBe("server/routes/api/todos/index.get.ts");
    const record = routeTarget("/api/todos/:id", "PATCH");
    expect(record.ok && record.value.filePath).toBe("server/routes/api/todos/[id].patch.ts");
    const nested = routeTarget("/api/todos/:id/files", "POST");
    expect(nested.ok && nested.value.filePath).toBe(
      "server/routes/api/todos/[id]/files/index.post.ts",
    );
    const bracket = routeTarget("/api/todos/[id]", "DELETE");
    expect(bracket.ok && bracket.value.filePath).toBe("server/routes/api/todos/[id].delete.ts");
  });

  it("refuses paths outside the router conventions", () => {
    for (const path of [
      "/api/../etc/passwd",
      "todos",
      "/todos",
      "/api/todos/",
      "/api/Todos",
      "/api",
    ]) {
      const result = routeTarget(path, "GET");
      expect(result.ok).toBe(false);
    }
    const traversal = routeTarget("/api/todos/:id/../../secrets", "GET");
    expect(traversal.ok).toBe(false);
  });

  it("refuses framework-owned paths and impossible method/path pairs", () => {
    expect(routeTarget("/__facilis/manifest", "GET").ok).toBe(false);
    expect(routeTarget("/api/auth/sso/start", "GET").ok).toBe(false);
    expect(routeTarget("/api/todos", "PATCH").ok).toBe(false);
    expect(routeTarget("/api/todos/:id", "POST").ok).toBe(false);
  });
});

describe("scaffoldRoute", () => {
  it("writes a GET collection that passes the validator with zero findings", async () => {
    const fixture = scaffoldFixture();
    const result = await scaffoldRoute(deps(fixture), { ...GET, table: "todos" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files).toEqual([
      { path: "server/routes/api/todos/index.get.ts", action: "create" },
    ]);
    const content = fixture.read("server/routes/api/todos/index.get.ts");
    expect(content).toContain("defineAuthorizedHandler");
    expect(content).toContain('dbTables: ["todos"]');
    expect(content).toContain('permission: ["todos:read"]');
    expect(content).toContain("db.select().from(todos)");
    const findings = await findingsOf(fixture, "server/routes/api/todos/index.get.ts");
    expect(findings.errors).toEqual([]);
    expect(findings.warnings).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("scaffolds a record route for every item method with zero findings", async () => {
    for (const [method, permission] of [
      ["GET", "todos:read"],
      ["PATCH", "todos:write"],
      ["DELETE", "todos:write"],
    ] as const) {
      const fixture = scaffoldFixture();
      const result = await scaffoldRoute(deps(fixture), {
        method,
        path: "/api/todos/:id",
        table: "todos",
        permission: [permission],
      });
      expect(result.ok, method).toBe(true);
      const path = "server/routes/api/todos/[id]." + method.toLowerCase() + ".ts";
      expect(fixture.read(path)).toContain("params: z.object({ id: z.uuid() })");
      const findings = await findingsOf(fixture, path);
      expect(findings.errors, method).toEqual([]);
      expect(findings.warnings, method).toEqual([]);
    }
  });

  it("scaffolds a POST collection whose body comes from the table's own columns", async () => {
    const fixture = scaffoldFixture();
    const result = await scaffoldRoute(deps(fixture), {
      method: "POST",
      path: "/api/todos",
      table: "todos",
      permission: ["todos:write"],
    });
    expect(result.ok).toBe(true);
    const path = "server/routes/api/todos/index.post.ts";
    const content = fixture.read(path);
    expect(content).toContain("title: z.string()");
    expect(content).toContain("done: z.boolean().optional()");
    expect(content).toContain("dueDate: z.iso.datetime().optional()");
    expect(content).toContain("new Date(body.dueDate)");
    // The owner is the session's user, never a client-supplied field.
    expect(content).toContain("ownerId: auth.userId");
    expect(content).not.toContain("ownerId: z.");
    const findings = await findingsOf(fixture, path);
    expect(findings.errors).toEqual([]);
    expect(findings.warnings).toEqual([]);
  });

  it("refuses a table the schema does not declare, and writes nothing", async () => {
    const fixture = scaffoldFixture();
    const before = [...fixture.sources.keys()];
    const result = await scaffoldRoute(deps(fixture), { ...GET, table: "unicorns" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refused).toBe("unknown-table");
    expect(result.message).toContain("todos");
    expect([...fixture.sources.keys()]).toEqual(before);
  });

  it("refuses an undeclared permission and an existing file", async () => {
    const fixture = scaffoldFixture();
    const undeclared = await scaffoldRoute(deps(fixture), {
      ...GET,
      table: "todos",
      permission: ["todos:admin"],
    });
    expect(undeclared.ok).toBe(false);
    expect(undeclared.ok === false && undeclared.refused).toBe("unknown-permission");

    await scaffoldRoute(deps(fixture), { ...GET, table: "todos" });
    const again = await scaffoldRoute(deps(fixture), { ...GET, table: "todos" });
    expect(again.ok).toBe(false);
    expect(again.ok === false && again.refused).toBe("file-exists");
  });

  it("planRoute refuses a table with no binding instead of guessing an import", () => {
    const plan = planRoute({
      method: "GET",
      path: "/api/todos",
      permission: ["todos:read"],
      table: {
        name: "todos",
        binding: null,
        columns: [],
        primaryKey: [],
        foreignKeys: [],
        indexes: [],
        checks: [],
        uniqueConstraints: [],
        unsupported: [],
        policies: [],
        rlsEnabled: true,
        systemOnly: false,
        scope: null,
        source: { file: "db/schema.ts", line: 1 },
        unknown: [],
      },
    });
    expect(plan.ok).toBe(false);
  });
});
