import { z } from "@facilis.dev/core/zod";
import { createApiClient } from "@facilis.dev/auth";
import { defineAuthorizedHandler, fail } from "@facilis.dev/core";
import config from "~/facilis.config";

const createClientSchema = z.object({
  name: z.string().min(1).max(80),
  role: z.string().min(1),
});

export default defineAuthorizedHandler(
  {
    permission: ["api-clients:write"],
    body: createClientSchema,
    // The role must be declared in facilis.config.ts; the service user, its role assignment
    // and the client row are framework auth state. `roles` is not in the declaration: it is a
    // system-only projection of the config, which is what the elevation validates against.
    dbTables: ["users", "user_roles", "api_clients"],
    description: "Create an API client; the secret is returned once and never again.",
  },
  async (_event, { auth, body, log, sudo }) => {
    // Validate against the static config first: no elevated work for an undeclared role.
    if (!Object.hasOwn(config.auth.roles, body.role)) {
      log.audit({
        operation: "auth:api-clients:create",
        outcome: "failed",
        errorCode: "invalid_input",
      });
      return fail("invalid_input", { role: "unknown_role" });
    }

    const created = await sudo(
      {
        operation: "auth:api-clients:create",
        reason: "the service user and its client row are framework state",
        tables: ["users", "user_roles", "api_clients"],
      },
      (elevatedDb) =>
        createApiClient(
          elevatedDb,
          { name: body.name, role: body.role, createdBy: auth.userId },
          config.auth,
        ),
    );

    // The client id is public; the secret and its hash are credentials, so only the id and
    // the validated role are audited.
    log.audit({
      operation: "auth:api-clients:create",
      outcome: "succeeded",
      details: { clientId: created.clientId, role: created.role },
    });

    // The plaintext secret is shown once, in this response: only its SHA-256 is stored.
    return {
      id: created.id,
      clientId: created.clientId,
      secret: created.secret,
      name: created.name,
      role: created.role,
    };
  },
);
