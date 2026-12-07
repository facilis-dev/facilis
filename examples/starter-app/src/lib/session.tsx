/**
 * Session provider, hooks and route guards (docs/FRONTEND.md section 4).
 *
 * The session cookie is the identity; the client only mirrors GET /api/auth/session into React
 * state so guards and chrome can render from it.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { t } from "@facilis.dev/core/i18n";
import { Spinner } from "../components/ui/spinner.tsx";
import { api } from "./api.ts";

export interface Session {
  authenticated: boolean;
  userId?: string;
  roles?: readonly string[];
  permissions?: readonly string[];
  /** Passkey-only accounts cannot sign in with a password (D-20261206). */
  passkeyOnly?: boolean;
  /** Whether the account can still prove itself with a password. */
  hasPassword?: boolean;
  /** The deployment's passkey policy (D-20261207): "enrolled" or "all" also block the password. */
  passkeyPolicy?: "off" | "enrolled" | "all";
}

export interface SessionValue {
  session: Session | null;
  loading: boolean;
  refresh(): Promise<void>;
  logout(): Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

/** Pure permission check for conditional UI: the session decides, never a role name. */
export function hasPermission(session: Session | null, permission: string): boolean {
  if (session === null || !session.authenticated) return false;
  return session.permissions?.includes(permission) ?? false;
}

/** Where a protected route sent the user before login; "/" when they arrived directly. */
export function loginTarget(state: unknown): string {
  if (typeof state === "object" && state !== null && "from" in state) {
    const from = (state as { from: unknown }).from;
    if (typeof from === "string" && from.length > 0) return from;
  }
  return "/";
}

const EMAIL_STORAGE_KEY = "facilis.session.email";

/**
 * Remembers the email used at sign-in for display only (sidebar identity). The session cookie
 * stays the single identity: nothing here is trusted for authorization.
 */
export function rememberEmail(email: string): void {
  try {
    globalThis.localStorage?.setItem(EMAIL_STORAGE_KEY, email);
  } catch {
    // Display-only: no storage means the shell falls back to the generic account label.
  }
}

export function rememberedEmail(): string | null {
  try {
    return globalThis.localStorage?.getItem(EMAIL_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const refresh = useCallback(async () => {
    try {
      setSession(await api<Session>("/api/auth/session"));
    } catch {
      // An unreachable session endpoint means "anonymous" to the guards; it must not brick boot.
      setSession({ authenticated: false });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      // The cookie is cleared server-side on every exit path; a failed call must not trap the
      // user in the app, so continue to the anonymous state and the login route.
    }
    await refresh();
    navigate("/login", { replace: true });
  }, [navigate, refresh]);

  const value = useMemo<SessionValue>(
    () => ({ session, loading, refresh, logout }),
    [session, loading, refresh, logout],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (value === null) throw new Error("useSession must be used inside <SessionProvider>");
  return value;
}

function GuardSpinner() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center p-8">
      <Spinner label={t("common.loading")} />
    </div>
  );
}

/** Renders the route only for an authenticated session; anonymous users go to /login. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useSession();
  const location = useLocation();
  if (loading) return <GuardSpinner />;
  if (session?.authenticated !== true) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}

/** Keeps login/register unreachable once the session exists. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const { session, loading } = useSession();
  if (loading) return <GuardSpinner />;
  if (session?.authenticated === true) return <Navigate to="/" replace />;
  return <>{children}</>;
}
