/**
 * The router surface a project imports instead of declaring `react-router-dom` (D-20261213 §3).
 *
 * Declarative mode only, re-exported verbatim: `BrowserRouter` and `Routes` must be the same
 * module instance they always were, so context, navigation and hydration behave exactly as they
 * did when the project imported the router itself. `StaticRouter` travels too, because the
 * prerender pass renders the project's tree with it (D-202) and it has to come from this copy.
 *
 * The data-router API (`createBrowserRouter`, `RouterProvider`) stays out on purpose: the
 * contract is one explicit route table in `app.tsx`, not a second routing model.
 */
export {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Outlet,
  Route,
  Routes,
  StaticRouter,
  useHref,
  useLocation,
  useMatch,
  useNavigate,
  useParams,
  useResolvedPath,
  useSearchParams,
} from "react-router-dom";

export type {
  Location,
  NavigateFunction,
  NavigateOptions,
  Params,
  Path,
  To,
} from "react-router-dom";
