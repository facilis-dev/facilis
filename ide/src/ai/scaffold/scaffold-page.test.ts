import { describe, expect, it } from "vitest";

import type { FilePatch } from "@facilis.dev/ai";

import { validatePatchesWithHost } from "../patch-validation";
import { insertRouteEntry, insertNavEntry, layoutTarget } from "./scaffold-entries";
import { insertLocaleKeys } from "./scaffold-locales";
import { scaffoldPage } from "./scaffold";
import { SCAFFOLD_SOURCES } from "./scaffold-fixture-project";
import { scaffoldFixture, type ScaffoldFixture } from "./scaffold-fixtures";
import { pageTarget, planPage } from "./scaffold-page";

function deps(fixture: ScaffoldFixture) {
  return { host: fixture.host, analysis: fixture.facts };
}

async function findingsOf(fixture: ScaffoldFixture, patches: readonly FilePatch[]) {
  return (await validatePatchesWithHost(patches, fixture.host)).validation;
}

const PAGE = "/inbox";
const PAGE_FILE = "src/pages/inbox.tsx";

describe("pageTarget / planPage", () => {
  it("derives the slug, the component and the route from a static path", () => {
    const target = pageTarget("/todos/archive");
    expect(target.ok && target.value).toEqual({
      slug: "todos-archive",
      routePath: "/todos/archive",
    });
    const plan = planPage({
      path: "/todos/archive",
      pagePrimitive: true,
      emptyState: true,
      libI18n: true,
      nav: true,
    });
    expect(plan.ok && plan.value.component).toBe("TodosArchivePage");
    expect(plan.ok && plan.value.filePath).toBe("src/pages/todos-archive.tsx");
    expect(plan.ok && Object.keys(plan.value.keys).toSorted()).toEqual([
      "nav.todos-archive",
      "pages.todos-archive.description",
      "pages.todos-archive.empty.description",
      "pages.todos-archive.empty.title",
      "pages.todos-archive.title",
    ]);
  });

  it("refuses parameterized, uppercase and traversal page paths", () => {
    for (const path of ["/todos/:id", "/Todos", "/../etc", "todos/../x", "/todos/"]) {
      expect(pageTarget(path).ok, path).toBe(false);
    }
  });

  it("falls back to a plain section when the project ships no Page primitive", () => {
    const plan = planPage({
      path: "/contact",
      pagePrimitive: false,
      emptyState: false,
      libI18n: true,
      nav: false,
    });
    expect(plan.ok).toBe(true);
    const content = plan.ok ? plan.value.content : "";
    expect(content).toContain("<section");
    expect(content).not.toContain("components/ui/page.tsx");
    expect(content).not.toContain("empty-state");
  });
});

describe("insertRouteEntry", () => {
  it("puts the page inside the layout group and guards it like the template's pages", () => {
    const routed = insertRouteEntry(SCAFFOLD_SOURCES["src/app.tsx"] ?? "", {
      component: "InboxPage",
      routePath: PAGE,
      importPath: PAGE_FILE,
    });
    expect(routed.ok).toBe(true);
    const content = routed.ok ? routed.value : "";
    expect(content).toContain('import { InboxPage } from "./pages/inbox.tsx";');
    expect(content).toContain('path="/inbox"');
    expect(content).toContain("<RequireAuth>");
    expect(content.indexOf("<RequireAuth>")).toBeLessThan(content.indexOf("<InboxPage />"));
  });

  it("refuses a route the table already declares", () => {
    const routed = insertRouteEntry(SCAFFOLD_SOURCES["src/app.tsx"] ?? "", {
      component: "TodosPage",
      routePath: "/todos",
      importPath: "src/pages/todos.tsx",
    });
    expect(routed.ok).toBe(false);
  });

  it("finds the layout the group renders", () => {
    expect(layoutTarget(SCAFFOLD_SOURCES["src/app.tsx"] ?? "")).toEqual({
      component: "AppLayout",
      specifier: "./layouts/app-layout.tsx",
      path: "src/layouts/app-layout.tsx",
    });
  });
});

describe("insertNavEntry", () => {
  it("clones the layout's first link, keeping its classes and swapping target and label", () => {
    const layout = SCAFFOLD_SOURCES["src/layouts/app-layout.tsx"] ?? "";
    const inserted = insertNavEntry(layout, { routePath: PAGE, navKey: "nav.inbox" });
    expect(inserted.ok).toBe(true);
    const content = inserted.ok && inserted.value !== null ? inserted.value.content : "";
    expect(content.match(/<NavLink/g)).toHaveLength(2);
    expect(content).toContain('to="/inbox"');
    expect(content).toContain('{t("nav.inbox")}');
    expect(content).toContain('to="/todos"');
  });

  it("reports null when the layout has no NavLink list to extend", () => {
    const inserted = insertNavEntry("<div />", { routePath: PAGE, navKey: "nav.inbox" });
    expect(inserted).toEqual({ ok: true, value: null });
  });
});

describe("insertLocaleKeys", () => {
  it("keeps every existing line, including a duplicate key, and groups the new one", () => {
    const text = [
      "{",
      '  "nav.todos": "Todos",',
      '  "todos.title": "Todos",',
      '  "todos.title": "Todos again",',
      '  "todos.done": "Done"',
      "}",
      "",
    ].join("\n");
    const inserted = insertLocaleKeys(text, { "todos.empty": "Nothing here yet." });
    expect(inserted.ok).toBe(true);
    const content = inserted.ok ? inserted.value : "";
    expect(content.match(/"todos\.title"/g)).toHaveLength(2);
    // It lands last, so it is the one member with no trailing comma (valid JSON).
    expect(content).toContain(`  "todos.done": "Done",\n  "todos.empty": "Nothing here yet."`);
    expect(content.indexOf('"todos.empty"')).toBeGreaterThan(content.indexOf('"todos.done"'));
    expect(JSON.parse(content)["todos.empty"]).toBe("Nothing here yet.");
  });

  it("refuses a catalogue that is not valid JSON", () => {
    expect(insertLocaleKeys("{", { "a.b": "c" }).ok).toBe(false);
  });
});

describe("scaffoldPage", () => {
  it("writes the page, both catalogues, the route entry and the nav entry", async () => {
    const fixture = scaffoldFixture();
    const result = await scaffoldPage(deps(fixture), { path: PAGE, title: "Inbox" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((file) => file.path)).toEqual([
      "locales/en.json",
      "locales/it.json",
      PAGE_FILE,
      "src/app.tsx",
      "src/layouts/app-layout.tsx",
    ]);
    expect(fixture.read(PAGE_FILE)).toContain('t("pages.inbox.title")');
    expect(fixture.read("src/app.tsx")).toContain('path="/inbox"');
    expect(fixture.read("src/layouts/app-layout.tsx")).toContain('{t("nav.inbox")}');
    expect(JSON.parse(fixture.read("locales/en.json"))["pages.inbox.title"]).toBe("Inbox");
    // Parity: every locale catalogue carries the same keys (rule 13, D-218).
    expect(Object.keys(JSON.parse(fixture.read("locales/it.json")))).toEqual(
      Object.keys(JSON.parse(fixture.read("locales/en.json"))),
    );
    const findings = await findingsOf(fixture, [
      { path: PAGE_FILE, action: "update", content: fixture.read(PAGE_FILE) },
      { path: "src/app.tsx", action: "update", content: fixture.read("src/app.tsx") },
    ]);
    expect(findings.errors).toEqual([]);
    expect(findings.warnings).toEqual([]);
  });

  it("flag the page when its key is removed from the catalogue (the key is real)", async () => {
    const fixture = scaffoldFixture();
    await scaffoldPage(deps(fixture), { path: PAGE, title: "Inbox" });
    const catalogue = JSON.parse(fixture.read("locales/en.json")) as Record<string, string>;
    delete catalogue["pages.inbox.title"];
    fixture.sources.set("locales/en.json", JSON.stringify(catalogue, null, 2) + "\n");
    // Rule 13 checks the files of the patch set, so the page is patched alongside the
    // catalogue it lost its key from — exactly what a later edit of that page would do.
    const findings = await findingsOf(fixture, [
      { path: "locales/en.json", action: "update", content: fixture.read("locales/en.json") },
      { path: PAGE_FILE, action: "update", content: fixture.read(PAGE_FILE) },
    ]);
    const flagged = [...findings.errors, ...findings.warnings].filter(
      (finding) => finding.rule === "i18n-keys-registered" && finding.file === PAGE_FILE,
    );
    expect(flagged.length).toBe(1);
    expect(flagged[0]?.message).toContain("pages.inbox.title");
  });

  it("states that no nav entry was added when the layout has no NavLink", async () => {
    const fixture = scaffoldFixture({
      "src/layouts/app-layout.tsx":
        'import { Outlet } from "react-router-dom";\n\nexport function AppLayout() {\n  return <Outlet />;\n}\n',
    });
    const result = await scaffoldPage(deps(fixture), { path: PAGE, title: "Inbox" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.map((file) => file.path)).not.toContain("src/layouts/app-layout.tsx");
    expect(result.notes.join("")).toContain("not linked in the navigation");
  });

  it("refuses a page file that already exists, and writes nothing", async () => {
    const fixture = scaffoldFixture();
    const before = [...fixture.sources.keys()];
    const result = await scaffoldPage(deps(fixture), { path: "/todos" });
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.refused).toBe("file-exists");
    expect([...fixture.sources.keys()]).toEqual(before);
  });
});
