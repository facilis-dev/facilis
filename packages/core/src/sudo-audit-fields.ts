/**
 * The audit entry an elevation starts from (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role).
 *
 * Split from `sudo.ts` to keep both modules under the file-length limit: the elevation
 * machinery decides *whether* to elevate, these builders decide *what the entry says*. The
 * entry distinguishes the actor (who asked: a user or a `system:<purpose>` label) from the
 * impersonated account (`serviceUserId` plus the effective `roles` the block could reach).
 */

import type { AuthContext } from "@facilis.dev/auth";
import type { ServiceAccount, SudoAuditEvent } from "@facilis.dev/db";

import type { FacilisRequestEvent } from "./event.ts";
import type { CreateElevationContextInput, SudoOptions } from "./sudo.ts";

/** Fields an actor-specific builder leaves to the shared one. */
type ActorFields =
  | "id"
  | "event"
  | "at"
  | "actor"
  | "actorUserId"
  | "actorRoles"
  | "sessionHash"
  | "roles"
  | "serviceUserId";

/** A session caller: the human is the actor, the account is what actually ran. */
export function userAuditBase(
  input: CreateElevationContextInput,
  auth: AuthContext,
  options: SudoOptions,
  account: ServiceAccount,
  id: string,
): Omit<SudoAuditEvent, "event" | "at"> {
  return {
    id,
    actor: `user:${auth.userId}`,
    actorUserId: auth.userId,
    ...(auth.sessionHash === undefined ? {} : { sessionHash: auth.sessionHash }),
    actorRoles: auth.roles,
    roles: account.roles,
    serviceUserId: account.userId,
    ...commonAuditFields(input, options),
  };
}

/** An anonymous caller: its label is the actor, and there is no session hash to record. */
export function anonymousAuditBase(
  input: CreateElevationContextInput,
  options: SudoOptions,
  account: ServiceAccount,
  id: string,
): Omit<SudoAuditEvent, "event" | "at"> {
  return {
    id,
    // The label is the actor: no actorUserId and no sessionHash, even when the route happens
    // to carry a session (the callback runs as the account, not as the user).
    actor: options.actor ?? "system:unknown",
    roles: account.roles,
    serviceUserId: account.userId,
    ...commonAuditFields(input, options),
  };
}

function commonAuditFields(
  input: CreateElevationContextInput,
  options: SudoOptions,
): Omit<SudoAuditEvent, ActorFields> {
  return {
    tenantId: input.tenantId,
    ...routeFields(input.event),
    ...(input.permissions[0] === undefined ? {} : { permission: input.permissions[0] }),
    operation: options.operation,
    reason: options.reason,
    tables: [...options.tables],
  };
}

/** Route/method/request id: the entry must say where it happened, never what it contained. */
function routeFields(
  event: FacilisRequestEvent,
): Pick<SudoAuditEvent, "method"> & { route?: string; requestId?: string } {
  const url = readUrl(event);
  return {
    ...(url === null ? {} : { route: url.pathname }),
    method: event.req.method ?? "GET",
    ...readRequestId(event.req.headers),
  };
}

function readUrl(event: FacilisRequestEvent): URL | null {
  const url = event.req.url;
  if (typeof url !== "string") return null;
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function readRequestId(headers: Headers): { requestId?: string } {
  const requestId = headers.get("x-request-id");
  return requestId === null || requestId.length === 0 ? {} : { requestId };
}
