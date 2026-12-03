# Auth

Who may do what, how a request proves it, and the files each answer lives in. `facilis.config.ts`
is the declaration; `docs/ARCHITECTURE.md` explains how the server reads it.

## The declaration (`facilis.config.ts`)

- `auth.permissions` — the flat list of permission names the app can grant (`todos:read`,
  `users:read`, …). A permission is a name, not a route: routes declare which names they need.
- `auth.roles` — role name to permission list (`admin` holds `*`).
- `auth.defaultRole` — what a new account gets (`user`).
- `auth.sessionDurationMs` — how long a session lasts.

`role_permissions` is a projection of this declaration, written by the release artifact's seed
statements and applied by the operator (D-158/D-204). It is never edited by hand, and a role not
declared here cannot be granted.

## The auth surface

| Path                                         | Job                                                                                     |
| -------------------------------------------- | --------------------------------------------------------------------------------------- |
| `server/routes/api/auth/register.post.ts`    | Create an account; the first one is the operator's admin (D-150).                       |
| `server/routes/api/auth/login.post.ts`       | Password login, session cookie.                                                         |
| `server/routes/api/auth/logout.post.ts`      | End the session.                                                                        |
| `server/routes/api/auth/session.get.ts`      | The current session, or `authenticated: false`.                                         |
| `server/routes/api/auth/verify-email.get.ts` | The emailed verification link (D-156).                                                  |
| `src/lib/session.tsx`                        | Client guards: an authenticated session, the role and permission checks the UI mirrors. |

The framework middleware resolves the session before any handler runs; a handler reads
`event.context.auth` and never a token. `/api/auth/sso/**` is framework-owned (D-120) and needs
no project route.

## Adding a permission

1. Add the name to `auth.permissions` and to the roles that hold it in `facilis.config.ts`.
2. Declare it in the `permission` array of every route that needs it.
3. Mirror it in the UI guard where a control is hidden, and keep the server check authoritative.

## Row scope

Authorization is not only the permission: every RLS-scoped table also carries its policy, and
`drizzle-policy` scopes reads and writes to the tenant and owner columns declared in
`facilis.config.ts` (`db.tenantColumns`, `db.ownerColumns`). A handler that needs a cross-owner
view uses `ctx.sudo` and declares the tables it touches — never a raw Drizzle client (D-136).

## Email verification

Enabled in `facilis.config.ts` (D-156). In development and test, with no
`FACILIS_EMAIL_WEBHOOK_URL`, registration verifies the account immediately: no mailbox, no link
and no manual step, so the demo, the IDE smoke run and the assistant can log in straight after
registering. The dev log prints one line saying so and never the link, because the token is
consumed at registration. Production needs a webhook or every new account stays unverified
(fail-closed); set `FACILIS_INITIAL_ADMIN` and `FACILIS_INITIAL_ADMIN_TOKEN` to bootstrap the
first administrator.
