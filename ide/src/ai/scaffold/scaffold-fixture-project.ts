// The todo-app project the scaffold tests generate into (issue #264).
//
// Test-only, like its consumer: the scaffold's contract is "the generated file passes the
// 24-rule validator", so the fixture project carries the real shapes (RLS-scoped table,
// declared permissions, page primitives, a NavLink layout) instead of stubs.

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
