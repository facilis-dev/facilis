import { eq } from "drizzle-orm";
import { createSession, PasskeyError, users } from "@facilis.dev/auth";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { setSessionCookie } from "../session-cookie.ts";
import type { PasskeyRequestContext } from "./passkeys-http.ts";

/**
 * Session issuance for the passkey ceremonies (D-202612060-passkey-authentication, D-038).
 *
 * Split from `passkeys.ts` to keep both modules under the production file limit. The account is
 * not signed in yet, so the session insert cannot run on the anonymous request scope:
 * `sessions` inherits the parent `users` row, and the tightened `users` policy needs an
 * identity. The narrow elevation covers exactly the load+insert, never the ceremony
 * (D-20261212-authentication-reads-are-a-definer-surface-not-an-elevation).
 */

export interface PasskeySessionUser {
  readonly id: string;
  readonly email: string;
}

/** Loads the account a ceremony is about; a vanished row is an authorization failure. */
export async function loadPasskeyUser(
  db: PolicyScopedDatabase,
  userId: string,
): Promise<PasskeySessionUser> {
  const rows = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const user = rows[0];
  if (user === undefined) throw new PasskeyError("passkey_user_not_found");
  return user;
}

/** Creates the session and stages its cookie on the event response (D-038). */
export async function issuePasskeySession(
  context: PasskeyRequestContext,
  userId: string,
): Promise<PasskeySessionUser> {
  const ttlMs = context.config.auth.sessionDurationMs;
  const created = await context.sudo(
    {
      actor: "system:auth",
      operation: "auth:session:create",
      reason: "The passkey ceremony verified before a session exists.",
      tables: ["users", "sessions"],
    },
    async (elevatedDb) => {
      const user = await loadPasskeyUser(elevatedDb, userId);
      const session = await createSession(elevatedDb, userId, { ttlMs });
      return { user, session };
    },
  );
  setSessionCookie(context.event, created.session.id, { ttlMs });
  return created.user;
}
