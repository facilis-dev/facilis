import { eq } from "@facilis.dev/db/pg-core";
import { defineAuthorizedHandler, fail } from "@facilis.dev/core";
import { users } from "@facilis.dev/auth";
import config from "~/facilis.config";

export default defineAuthorizedHandler(
  {
    permission: [],
    // The account page needs the passkey-only state and whether a password exists at all
    // (D-20261206); the rest of the identity still comes from the session middleware.
    dbTables: ["users"],
    dbColumns: ["users.id", "users.passkeyOnly", "users.passwordHash"],
    description: "Return the current session, or authenticated: false.",
  },
  async (event, { db }) => {
    const auth = event.context.auth ?? null;
    if (auth === null) return { authenticated: false };

    if (typeof auth.userId !== "string") return fail("internal_error");

    const [user] = await db
      .select({ passkeyOnly: users.passkeyOnly, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, auth.userId))
      .limit(1);

    return {
      authenticated: true,
      userId: auth.userId,
      roles: auth.roles,
      permissions: auth.permissions,
      passkeyOnly: user?.passkeyOnly ?? false,
      hasPassword: user?.passwordHash !== null && user?.passwordHash !== undefined,
      // The settings UI explains the deployment policy ("enrolled" ends the password for this
      // account as soon as a passkey exists); "off" when the feature is not enabled.
      passkeyPolicy: config.auth.passkeys.enabled ? config.auth.passkeys.enforcement : "off",
    };
  },
);
