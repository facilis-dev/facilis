// A small, real project for the scaffold tests (issue #264).
//
// The scaffold's contract is "the generated file passes the 24-rule validator", so the tests
// cannot use a stub: this fixture carries the todo app's shape (RLS-scoped table, declared
// permissions, page primitives, a NavLink layout) and the write engine re-validates every
// write exactly like the chat's engine. Test-only — nothing in the app imports this module.

import type { Analysis, FilePatch } from "@facilis.dev/ai";

import { analyzeHostFiles } from "../analysis-fixtures";
import { finding, findingsOutcome } from "../chat-write-types";
import type { ChatWrites, WriteDryRun, WriteOutcome } from "../chat-writes";
import { countOccurrences, replaceAll, replaceOnce } from "../find-replace";
import { findingsJson } from "../ptc/protocol";
import { validatePatchesWithHost, type PatchValidationHost } from "../patch-validation";

const CONFIG = `import { defineConfig } from "@facilis.dev/core";

export default defineConfig({
  auth: {
    permissions: ["todos:read", "todos:write"],
    roles: { admin: ["*"], user: ["todos:read", "todos:write"] },
    defaultRole: "user",
  },
});
`;

const SCHEMA = `import { boolean, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { ownerIsolationPolicy, tenantColumn, tenantIsolationPolicy } from "@facilis.dev/db";

export const todos = pgTable(
  "todos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantColumn(),
    ownerId: uuid("owner_id").notNull(),
    title: text("title").notNull(),
    done: boolean("done").notNull().default(false),
    dueDate: timestamp("due_date", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [tenantIsolationPolicy(), ownerIsolationPolicy()],
).enableRLS();
`;

const APP = `import { Route, Routes } from "react-router-dom";
import { AppLayout } from "./layouts/app-layout.tsx";
import { RequireAuth, SessionProvider } from "./lib/session.tsx";
import { TodosPage } from "./pages/todos.tsx";

export function App() {
  return (
    <SessionProvider>
      <Routes>
        <Route element={<AppLayout />}>
          <Route
            path="/todos"
            element={
              <RequireAuth>
                <TodosPage />
              </RequireAuth>
            }
          />
        </Route>
        <Route path="*" element={<TodosPage />} />
      </Routes>
    </SessionProvider>
  );
}
`;

const LAYOUT = `import { NavLink, Outlet } from "react-router-dom";
import { t } from "../lib/i18n.tsx";

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <nav aria-label={t("nav.primary")}>
        <NavLink
          className={({ isActive }) => (isActive ? "font-semibold" : "text-muted-foreground")}
          to="/todos"
        >
          <span>{t("nav.todos")}</span>
        </NavLink>
      </nav>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
`;

const SESSION = `import type { ReactNode } from "react";

export function SessionProvider(props: { children: ReactNode }) {
  return props.children;
}

export function RequireAuth(props: { children: ReactNode }) {
  return props.children;
}
`;

const I18N = `export function t(key: string): string {
  return key;
}
`;

const PAGE = `import type { ReactNode } from "react";

export function Page(props: { title: string; description?: string; children: ReactNode }) {
  return (
    <section>
      <h1>{props.title}</h1>
      {props.children}
    </section>
  );
}
`;

const EMPTY = `export function EmptyState(props: { title: string; description?: string }) {
  return <p>{props.title}</p>;
}
`;

const TODOS_PAGE = `import { Page } from "../components/ui/page.tsx";
import { t } from "../lib/i18n.tsx";

export function TodosPage() {
  return <Page title={t("todos.title")}>Nothing here yet.</Page>;
}
`;

const LOCALES = JSON.stringify(
  { "nav.primary": "Primary", "nav.todos": "Todos", "todos.title": "Todos" },
  null,
  2,
).concat("\n");

const PACKAGE = JSON.stringify(
  {
    name: "scaffold-fixture",
    private: true,
    type: "module",
    dependencies: {
      "@facilis.dev/core": "workspace:*",
      "@facilis.dev/db": "workspace:*",
      "drizzle-orm": "0.45.4",
      react: "19.3.1",
      "react-router-dom": "7.18.5",
      zod: "4.6.7",
    },
  },
  null,
  2,
);

const TSCONFIG = JSON.stringify({ compilerOptions: { paths: { "~/*": ["./*"] } } }, null, 2);

export const SCAFFOLD_SOURCES: Readonly<Record<string, string>> = {
  "facilis.config.ts": CONFIG,
  "db/schema.ts": SCHEMA,
  "package.json": PACKAGE,
  "tsconfig.json": TSCONFIG,
  "locales/en.json": LOCALES,
  "locales/it.json": LOCALES,
  "src/app.tsx": APP,
  "src/layouts/app-layout.tsx": LAYOUT,
  "src/lib/i18n.tsx": I18N,
  "src/lib/session.tsx": SESSION,
  "src/components/ui/page.tsx": PAGE,
  "src/components/ui/empty-state.tsx": EMPTY,
  "src/pages/todos.tsx": TODOS_PAGE,
};

export interface ScaffoldFixture {
  readonly host: PatchValidationHost & { readonly writes: ChatWrites };
  /** The live project: the write engine mutates it as the scaffold writes. */
  readonly sources: Map<string, string>;
  read(path: string): string;
  /** The turn's cached analyzer facts, as the PTC router would supply them. */
  facts(): Promise<Analysis>;
}

/** A project whose write engine validates and applies, i.e. the real path minus git. */
export function scaffoldFixture(overrides: Readonly<Record<string, string>> = {}): ScaffoldFixture {
  const sources = new Map(Object.entries({ ...SCAFFOLD_SOURCES, ...overrides }));
  const read = (path: string): string => sources.get(path) ?? "";
  const analyze = (
    patches: readonly FilePatch[],
    _signal?: AbortSignal,
    overlay?: readonly FilePatch[],
  ) =>
    analyzeHostFiles([...sources.keys()], async (path) => read(path), [
      ...(overlay ?? []),
      ...patches,
    ]);
  const host: PatchValidationHost = {
    files: () => [...sources.keys()],
    read: async (path) => read(path),
    manifestBase: () => null,
    // Rule 1's parser: the tests have no editor service, so a clean check is the honest stub.
    syntaxChecker: () => ({ check: async () => [] }),
    analyze,
  };
  const writes: ChatWrites = {
    beginTurn() {},
    turnWrites: () => [],
    takeGateFailure: () => null,
    takeSchemaConfirmation: () => null,
    takeSurfaceConfirmation: () => null,
    discardPendingSurface() {},
    outage: () => false,
    undoTurn: async () => ({ ok: true, errors: [] }),
    applyPending: async () => ({ ok: false, path: "", errors: [], warnings: [] }),
    applyPendingSurface: async () => ({ ok: false, path: "", errors: [], warnings: [] }),
    // The scaffold writes whole files; the edit and dry-run tools land here as the turn's engine
    // exposes them (#262), with the same exact-match contract so a later test can rely on them.
    async editFile(path, find, replace, all = false): Promise<WriteOutcome> {
      const current = sources.has(path) ? read(path) : "";
      const count = countOccurrences(current, find);
      if (count === 0 || (count > 1 && !all)) {
        return findingsOutcome(path, [
          finding("edit-find", path, "find must match once.", "Extend find or pass all: true."),
        ]);
      }
      const next =
        count > 1 ? replaceAll(current, find, replace) : replaceOnce(current, find, replace);
      return writes.writeFile(path, next);
    },
    async validateWrite(path, content, signal): Promise<WriteDryRun> {
      const patch: FilePatch = { path, content, action: sources.has(path) ? "update" : "create" };
      const checked = await validatePatchesWithHost([patch], host, {
        requiresConfirmation: true,
        ...(signal === undefined ? {} : { signal }),
      });
      const { validation } = checked;
      return {
        ok: validation.ok,
        path,
        errors: findingsJson(validation.errors),
        warnings: findingsJson(validation.warnings),
        destructive: validation.destructive === true,
        surface: (validation.surfaceRequests ?? []).length > 0,
      };
    },
    async writeFile(path, content): Promise<WriteOutcome> {
      const action = sources.has(path) ? "update" : "create";
      const checked = await validatePatchesWithHost([{ path, action, content }], host);
      if (!checked.validation.ok) {
        return {
          ok: false,
          path,
          errors: findingsJson(checked.validation.errors),
          warnings: findingsJson(checked.validation.warnings),
        };
      }
      sources.set(path, content);
      return {
        ok: true,
        path,
        action,
        bytes: content.length,
        destructive: false,
        added: 1,
        removed: 0,
      };
    },
    async deleteFile(path): Promise<WriteOutcome> {
      sources.delete(path);
      return {
        ok: true,
        path,
        action: "delete",
        bytes: 0,
        destructive: false,
        added: 0,
        removed: 1,
      };
    },
  };
  return {
    host: { ...host, writes },
    sources,
    read,
    facts: async () => (await analyze([])).after,
  };
}
