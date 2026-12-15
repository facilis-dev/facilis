/**
 * The app shell (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).
 *
 * A project declares only `@facilis.dev/*`, `react`, `react-dom` and `vite`, so the router
 * arrives through this package instead of the project's own manifest. This is a re-export and
 * nothing else: the one copy the package owns, the same functions and components, and a
 * `react`/`react-dom` peer that keeps the project's React instance the only one.
 *
 * The route table stays project code (`docs/FRONTEND.md` §2): there is no hidden router, no
 * file-based convention and no wrapper the project cannot override.
 */
export * from "./router.ts";
export { appBasePath } from "./app-base.ts";
