/**
 * `@facilis.dev/db/pg-core`: the table-builder and operator surface the schema DSL uses,
 * re-exported from the package's own `drizzle-orm` dependency
 * (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).
 *
 * `db/schema.ts` imports this instead of the library, so a project declares no `drizzle-orm`
 * and still builds tables with the instance the framework uses. The analyzer classifies the
 * subpath as `pg-core` (packages/analyze/src/passes/schema-dsl.ts): a table builder it cannot
 * classify stops producing D-157 facts, so the mapping ships with the subpath (SPEC §5.2).
 */
export * from "drizzle-orm/pg-core";
export * from "drizzle-orm";
// Both modules re-export these type aliases, so a double star export is ambiguous; naming the
// pg-core copy (the one the schema DSL reads) keeps the surface explicit.
export type {
  ColumnsWithTable,
  SelectedFields,
  SelectedFieldsFlat,
  SelectedFieldsOrdered,
  TableConfig,
} from "drizzle-orm/pg-core";
