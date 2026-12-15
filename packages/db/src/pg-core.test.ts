import { getTableName, sql as upstreamSql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { eq, pgTable, sql, text, uuid } from "./pg-core.ts";

describe("@facilis.dev/db/pg-core", () => {
  it("is the same module instance as the package's own drizzle-orm dependency", () => {
    expect(sql).toBe(upstreamSql);
  });

  it("builds a table and an operator expression", () => {
    const notes = pgTable("notes", {
      id: uuid("id").primaryKey(),
      title: text("title").notNull(),
    });
    expect(getTableName(notes)).toBe("notes");
    expect(eq(notes.title, "hello")).toBeDefined();
  });
});
