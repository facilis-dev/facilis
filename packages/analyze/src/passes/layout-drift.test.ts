/**
 * D-20261213 layout-drift (#349): a moved tree, an unresolved entry file or a declared-but-empty
 * set must fail loudly, and a surface the project does not use must stay silent. Each reason code
 * is covered positively and negatively, so a false positive on a legitimate layout shows up here
 * before it blocks a build.
 */

import { describe, expect, it } from "vitest";

import { analyzeProject } from "../analyze.ts";
import { PROJECT_LAYOUT } from "../layout.ts";
import { createOxcParser } from "../node.ts";
import { LAYOUT_DRIFT } from "./layout-drift.ts";

const PARSER = createOxcParser();

const CORE = 'import { defineConfig, defineAuthorizedHandler } from "@facilis.dev/core";\n';
const AUTH = 'auth: { defaultRole: "user", roles: { user: [] } }';
const SCHEMA =
  'import { pgTable, text } from "drizzle-orm/pg-core";\n' +
  'export const todos = pgTable("todos", { id: text("id") });\n';
const JOB =
  'import { defineJob } from "@facilis.dev/core";\n' +
  'export default defineJob({ name: "sync", dbTables: [], run: async () => ({}) });\n';
const WORKFLOW =
  'import { defineWorkflow } from "@facilis.dev/core";\n' +
  'export default defineWorkflow({ name: "purge", steps: [{ job: "sync" }] });\n';
const VIEW_HEADER =
  'import { sql } from "drizzle-orm";\n' +
  'import { defineView } from "@facilis.dev/db";\n' +
  'import { text } from "drizzle-orm/pg-core";\n';

function view(binding: string, name: string): string {
  return (
    VIEW_HEADER +
    "export const " +
    binding +
    ' = defineView({ name: "' +
    name +
    '", columns: { id: text("id") }, query: sql`select 1` });\n'
  );
}

function config(sections = ""): string {
  return (
    CORE +
    "export default defineConfig({ " +
    AUTH +
    (sections.length > 0 ? ", " + sections : "") +
    " });\n"
  );
}

function route(dbTables: string[] = [], handler = "async () => ({})"): string {
  return (
    CORE +
    "export default defineAuthorizedHandler({ permission: [], dbTables: " +
    JSON.stringify(dbTables) +
    " }, " +
    handler +
    ");\n"
  );
}

function app(importPath: string): string {
  return (
    'import { Route, Routes } from "react-router-dom";\n' +
    'import { HomePage } from "' +
    importPath +
    '";\n' +
    "export function App() {\n" +
    "  return (\n" +
    "    <Routes>\n" +
    '      <Route path="/" element={<HomePage />} />\n' +
    "    </Routes>\n" +
    "  );\n" +
    "}\n"
  );
}

function diagnosticsOf(files: Record<string, string>) {
  const analysis = analyzeProject({ files: new Map(Object.entries(files)), parser: PARSER });
  return analysis.diagnostics.filter((entry) =>
    (Object.values(LAYOUT_DRIFT) as readonly string[]).includes(entry.code),
  );
}

function codesOf(files: Record<string, string>): string[] {
  return diagnosticsOf(files)
    .map((entry) => entry.code)
    .toSorted();
}

describe("layout-drift: routes outside the route directories", () => {
  it("errors on a misplaced route file and names the expected and observed paths", () => {
    const diagnostics = diagnosticsOf({
      "facilis.config.ts": config(),
      "server/endpoints/todos.get.ts": route(),
    });
    expect(diagnostics.map((entry) => entry.code)).toEqual([LAYOUT_DRIFT.routesOutsideRouteDirs]);
    const message = diagnostics[0]?.message ?? "";
    expect(message).toContain("server/endpoints/todos.get.ts");
    // The same resolver the D-226 mount allowlist reads, so both quote one directory set.
    expect(message).toContain(PROJECT_LAYOUT.routes.dirs.join(" or "));
    expect(diagnostics[0]?.severity).toBe("error");
  });

  it("stays silent for helpers, declared surfaces, jobs and routed files", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "server/utils/format.ts":
          "export function formatId(id: string): string {\n  return id;\n}\n",
        "server/plugins/auth.ts": "export default function plugin(): void {}\n",
        "server/routes/todos.get.ts": route(),
        "server/jobs/sync.ts": JOB,
      }),
    ).toEqual([]);
  });
});

describe("layout-drift: schema entry (#350)", () => {
  it("accepts either entry in the contract's order", () => {
    expect(codesOf({ "facilis.config.ts": config(), "db/schema.ts": SCHEMA })).toEqual([]);
    // The folder form the ~ alias resolves: analyzed and mounted, so not drift.
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "db/schema/index.ts": SCHEMA,
        "server/routes/todos/index.get.ts": route(["todos"]),
      }),
    ).toEqual([]);
  });

  it("errors when db/** declares tables but no entry resolves", () => {
    const diagnostics = diagnosticsOf({
      "facilis.config.ts": config(),
      "db/tables/schema.ts": SCHEMA,
      "server/routes/todos/index.get.ts": route(["todos"]),
    });
    expect(diagnostics.map((entry) => entry.code)).toEqual([LAYOUT_DRIFT.schemaUnresolved]);
    expect(diagnostics[0]?.message).toContain("db/schema.ts");
    expect(diagnostics[0]?.message).toContain("db/schema/index.ts");
  });

  it("is silent when the project declares no schema", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "src/pages/home.tsx": "export function HomePage() {\n  return <div />;\n}\n",
      }),
    ).toEqual([]);
  });
});

describe("layout-drift: declared but empty table set", () => {
  it("errors when a route declares dbTables while no table is discovered (D-157)", () => {
    const diagnostics = diagnosticsOf({
      "facilis.config.ts": config(),
      "server/routes/todos/index.get.ts": route(["todos"]),
    });
    expect(diagnostics.map((entry) => entry.code)).toEqual([LAYOUT_DRIFT.tablesUnresolved]);
    expect(diagnostics[0]?.message).toContain("db/schema.ts");
    expect(diagnostics[0]?.message).toContain("todos");
  });

  it("errors when a job declares dbTables while no table is discovered", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "server/jobs/sync.ts":
          'import { defineJob } from "@facilis.dev/core";\n' +
          'export default defineJob({ name: "sync", dbTables: ["todos"], run: async () => ({}) });\n',
      }),
    ).toEqual([LAYOUT_DRIFT.tablesUnresolved]);
  });

  it("is silent when the declared tables resolve", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "db/schema.ts": SCHEMA,
        "server/routes/todos/index.get.ts": route(["todos"]),
      }),
    ).toEqual([]);
  });
});

describe("layout-drift: view discovery (#350)", () => {
  // Since #350 analysis and the generated views module share one predicate, so neither a nested
  // view nor the single-file entry is drift: flagging them would block a layout that works.
  it("is silent for a view nested below db/views/ at any depth", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "db/schema.ts": SCHEMA,
        "db/views/reports/active.ts": view("activeTodos", "active_todos"),
      }),
    ).toEqual([]);
  });

  it("is silent for a view declared in the single-file db/views.ts entry", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "db/schema.ts": SCHEMA,
        "db/views.ts": view("activeTodos", "active_todos"),
      }),
    ).toEqual([]);
  });

  it("is silent for one view per file under db/views/", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "db/schema.ts": SCHEMA,
        "db/views/active.ts": view("activeTodos", "active_todos"),
      }),
    ).toEqual([]);
  });
});

describe("layout-drift: locale catalogues", () => {
  it("errors when i18n.locales names a locale with no catalogue", () => {
    const diagnostics = diagnosticsOf({
      "facilis.config.ts": config('i18n: { locales: ["en", "it"] }'),
      "locales/en.json": '{ "app.title": "Todos" }',
    });
    expect(diagnostics.map((entry) => entry.code)).toEqual([LAYOUT_DRIFT.localesUnresolved]);
    expect(diagnostics[0]?.message).toContain("locales/it.json");
    expect(diagnostics[0]?.message).toContain("facilis.config.ts");
  });

  it("is silent when the catalogues exist or i18n is not declared", () => {
    expect(
      codesOf({
        "facilis.config.ts": config('i18n: { locales: ["en", "it"] }'),
        "locales/en.json": '{ "a": "A" }',
        "locales/it.json": '{ "a": "A" }',
      }),
    ).toEqual([]);
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "locales/en.json": '{ "a": "A" }',
      }),
    ).toEqual([]);
  });
});

describe("layout-drift: jobs and workflows", () => {
  it("errors when the config declares a jobs section with no job definition", () => {
    const diagnostics = diagnosticsOf({
      "facilis.config.ts": config("jobs: { maxConcurrent: 2 }"),
    });
    expect(diagnostics.map((entry) => entry.code)).toEqual([LAYOUT_DRIFT.jobsUnresolved]);
    expect(diagnostics[0]?.message).toContain("server/jobs/");
  });

  it("errors when a route enqueues a job with no job definition", () => {
    const diagnostics = diagnosticsOf({
      "facilis.config.ts": config(),
      "server/routes/sync.post.ts": route(
        [],
        'async (_event, { jobs }) => jobs.enqueue("sync", {})',
      ),
    });
    expect(diagnostics.map((entry) => entry.code)).toEqual([LAYOUT_DRIFT.jobsUnresolved]);
    expect(diagnostics[0]?.message).toContain("server/routes/sync.post.ts");
  });

  it("errors when the config declares a workflows section with no definition", () => {
    expect(codesOf({ "facilis.config.ts": config("workflows: { tickIntervalMs: 1000 }") })).toEqual(
      [LAYOUT_DRIFT.workflowsUnresolved],
    );
  });

  it("errors when a route starts a workflow with no definition", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "server/routes/purge.post.ts": route(
          [],
          'async (_event, { workflows }) => workflows.start("purge", {})',
        ),
      }),
    ).toEqual([LAYOUT_DRIFT.workflowsUnresolved]);
  });

  it("is silent when the definitions exist", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(
          "jobs: { maxConcurrent: 2 }, workflows: { tickIntervalMs: 1000 }",
        ),
        "server/jobs/sync.ts": JOB,
        "server/workflows/purge.ts": WORKFLOW,
      }),
    ).toEqual([]);
  });
});

describe("layout-drift: pages outside the pages tree", () => {
  it("errors when the router resolves a route element outside src/pages/", () => {
    const diagnostics = diagnosticsOf({
      "src/app.tsx": app("./routes/home.tsx"),
      "src/routes/home.tsx": "export function HomePage() {\n  return <div />;\n}\n",
    });
    expect(diagnostics.map((entry) => entry.code)).toEqual([LAYOUT_DRIFT.pagesUnresolved]);
    expect(diagnostics[0]?.message).toContain("src/routes/home.tsx");
    expect(diagnostics[0]?.message).toContain("src/pages/");
  });

  it("is silent for pages, chrome components and layout-only routes", () => {
    expect(
      codesOf({
        "src/app.tsx": app("./pages/home.tsx"),
        "src/pages/home.tsx": "export function HomePage() {\n  return <div />;\n}\n",
      }),
    ).toEqual([]);
    expect(
      codesOf({
        "src/app.tsx":
          'import { Route, Routes } from "react-router-dom";\n' +
          'import { AppLayout } from "./layouts/app-layout.tsx";\n' +
          "export function App() {\n" +
          "  return (\n" +
          "    <Routes>\n" +
          "      <Route element={<AppLayout />} />\n" +
          "    </Routes>\n" +
          "  );\n" +
          "}\n",
        "src/layouts/app-layout.tsx": "export function AppLayout() {\n  return <div />;\n}\n",
      }),
    ).toEqual([]);
  });
});

describe("layout-drift: silence and severity", () => {
  it("stays silent on a correct layout", () => {
    expect(
      codesOf({
        "facilis.config.ts": config(),
        "db/schema.ts": SCHEMA,
        "server/routes/todos/index.get.ts": route(["todos"]),
        "locales/en.json": '{ "app.title": "Todos" }',
        "src/app.tsx": app("./pages/home.tsx"),
        "src/pages/home.tsx": "export function HomePage() {\n  return <div />;\n}\n",
      }),
    ).toEqual([]);
  });

  it("stays silent on a static template that uses none of the surfaces", () => {
    expect(
      codesOf({
        "src/app.tsx": app("./pages/home.tsx"),
        "src/pages/home.tsx": "export function HomePage() {\n  return <div />;\n}\n",
        "vite.config.ts": "export default { plugins: [] };\n",
      }),
    ).toEqual([]);
  });

  it("never downgrades a drift to a warning", () => {
    const diagnostics = diagnosticsOf({
      "facilis.config.ts": config('i18n: { locales: ["en", "it"] }'),
      "db/schema/index.ts": SCHEMA,
      "server/endpoints/todos.get.ts": route(["todos"]),
      "src/app.tsx": app("./routes/home.tsx"),
      "src/routes/home.tsx": "export function HomePage() {\n  return <div />;\n}\n",
    });
    expect(diagnostics.length).toBeGreaterThan(3);
    expect(diagnostics.every((entry) => entry.severity === "error")).toBe(true);
  });
});
