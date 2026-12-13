# D-20261213-project-layout-contract — Project layout contract
**Status:** accepted (2026-12-13)

The framework discovers a project's DSL by walking directories and reading entry files, and the same
strings were written independently by the analyzer (`packages/analyze`), the Nitro module and runtime
(`packages/nitro`), the AI write policy (`packages/ai`) and the IDE (`ide/src`). They had already
drifted: the analyzer reads every file under `db/**` while the runtime mounts only `db/schema.ts`,
and the analyzer reads `db/views/**` recursively while the runtime reads one directory level. A
renamed folder therefore produced fewer facts with no diagnostic at all (epic #346).

**Decision.** The project layout is a framework contract with one resolver: the dependency-free
module `@facilis.dev/analyze/layout` owns every conventional path the framework discovers — the
server root, the route directories in discovery order, the non-route server surfaces
(plugin/middleware/module/task), the schema tree and its entry file, the views directory and its
single-file entry, `locales/`, the jobs and workflows directories, the client tree (pages, app file,
layouts, components, UI primitives) and the config files. Consumers import the constant instead of
writing the literal; `projectPathIn` adds a project root when the file map is rooted inside a larger
snapshot (the IDE), and `routeDirectoryOf` resolves the owning route directory in search order.

The schema entry resolves in one documented order: `db/schema.ts`, then `db/schema/index.ts` (the
order the project's `~` alias resolves), while the table set still spans all of `db/**`. Views are
`db/views.ts` plus every `.ts` module under `db/views/` at any depth, colocated tests excluded.
Analysis, the generated runtime modules and the revision walk read these same predicates
(`resolveSchemaEntry`, `isViewDeclarationPath`, `viewDeclarationPaths`), and a `db/**` tree that
declares tables while neither entry resolves fails the render with an explicit error naming both
paths instead of mounting an empty schema (#350).

This change migrates the analyzer, the Nitro module and runtime, the AI write policy and the IDE
modules that select, analyze, release and scaffold a project (#348). The IDE's template wiring and
the remaining copy sites move with the rest of the epic (#351, #352).

The module lives in the analyzer because the Nitro module, the AI tooling and the browser IDE already
depend on it, and because it must stay free of Node builtins: the analyzer worker imports it in the
browser. A guard test (`packages/analyze/src/layout-guard.test.ts`) scans every package's `src` and
the IDE's application code and fails when one of the contract paths this child owns — the route
directories, the schema entry, the views directory and `locales/` — reappears as a literal outside
the module; tests, fixtures and the i18n catalogues (user-facing copy) are excluded.

**The IDE reads the contract too (#351).** The browser analysis selects its files with
`PROJECT_LAYOUT`'s trees and root files, so a tree that moves changes what it reads and nothing else.
Because a withheld file never reaches the analyzer, the selection also reports the top-level folders it
dropped (`unanalyzedFolders`): the graph footer names them, which is the only surface that can — the
analyzer cannot diagnose a file it never received. The generated project's template globs keep literal
patterns (Vite cannot resolve a computed `import.meta.glob`), so `template-coverage.test.ts` proves the
coverage file by file against this module and the analyzer's own selection predicate, in both
directions; the schema pattern names the whole `db/` tree, so a split schema or a new view ships, and
`FRAMEWORK_TABLE_PACKAGES` is derived at test time from the installed packages' sources rather than
restated. The whole-path literal guard is widened to the IDE's project-facing layer.

**No behavior change.** This decision moves strings, not paths: the search order, the entry files and
the analyzer/nitro/IDE outputs stay identical. The analyzer's fact snapshots for all four examples are
byte-identical before and after.

**Non-goals.** A `layout-drift` diagnostic family that errors when a declared tree is empty or the
entry file does not resolve (#349), runtime schema/view discovery aligned with the analyzer (#350), an
IDE that derives its analysis selection and template inlining from this module (#351), gates that stay
location-independent (#352), and user-configurable paths: `server/` remains the framework-owned root
(D-034), and the fix for a moved folder is a shared resolver plus loud failure, not a folder picker.

Written by an AI agent on behalf of @kele23
