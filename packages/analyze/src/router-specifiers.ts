/**
 * The package specifiers that carry the router surface (D-20261213 §2, epic #347).
 *
 * `@facilis.dev/app` re-exports `react-router-dom` in declarative mode, so a project may reach
 * `<Routes>`, `<Link>` or `useNavigate` through either specifier. Older generated projects and
 * the repository's own fixtures still import the bare package; the facts about a route table,
 * a navigation target or a redirect must not depend on which one a file uses.
 */
const ROUTER_SPECIFIERS: ReadonlySet<string> = new Set(["react-router-dom", "@facilis.dev/app"]);

/** True for a specifier whose imported names are the router's own. */
export function isRouterSpecifier(specifier: string): boolean {
  return ROUTER_SPECIFIERS.has(specifier);
}
