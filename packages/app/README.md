# @facilis.dev/app

The **app shell** (epic #347,
D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface): the router a
project imports instead of declaring `react-router-dom` itself, and the one `appBasePath()`
helper that was copied into all four examples.

- **Router** — re-exported verbatim from `react-router-dom` v7 in declarative mode:
  `BrowserRouter`, `Routes`, `Route`, `Navigate`, `Outlet`, `Link`, `NavLink`,
  `StaticRouter` and the `useLocation`/`useNavigate`/`useParams`/`useSearchParams`
  hooks. The route table stays project code (`docs/FRONTEND.md` §2); there is no hidden router
  and no route convention the project cannot override.
- **`appBasePath(pathname?)`** — `"/preview/3000"` inside the IDE preview, `""` for a
  normal deploy, read from the pathname (numeric port only, the rule of D-237). The router's
  `basename` and the project's fetch wrapper use the same value.

```tsx
// src/main.tsx
import { BrowserRouter, appBasePath } from "@facilis.dev/app";

// src/app.tsx
import { Navigate, Route, Routes } from "@facilis.dev/app";
```

`react` and `react-dom` are **optional peers** (`^18 || ^19`): the project owns the single
React instance, and this package never pulls one in. `react-router-dom` is an exact pinned
dependency, so the install tree carries exactly one router — a router major is a breaking
change of this package, never a patch.
