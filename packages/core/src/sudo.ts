/**
 * The route context's audited elevation (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role):
 * one API, `ctx.sudo`.
 *
 * The elevation impersonates a service account inside a SAVEPOINT of the request transaction
 * and appends the audit entries (started first, fail closed) before the identity changes. The
 * route's own RBAC check is unchanged; the elevation is for operations the business rule
 * requires but the caller's permissions/RLS must not allow directly.
 *
 * One API, two caller shapes. With a session the caller must NOT pass `actor` (the entry
 * records the human as the actor) and the impersonated account is the deployment's `system`
 * account. Without a session — registration, verification, SSO callbacks, TOTP — the caller
 * MUST name its actor, and omitting it fails closed before any audit entry is written. An
 * elevation can never nest inside another elevation.
 */

import type { AuthContext } from "@facilis.dev/auth";
import {
  guardDatabase,
  runWithServiceAccount,
  TableAccessError,
  writeSudoAudit,
  type PolicyScopedDatabase,
  type ServiceAccount,
  type SudoAuditEvent,
} from "@facilis.dev/db";

import type { FacilisRequestEvent } from "./event.ts";
import { anonymousAuditBase, userAuditBase } from "./sudo-audit-fields.ts";

/** What a sudo call must say about itself; all of it is audited. */
export interface SudoOptions {
  /** Stable operation label, e.g. "order-request:create" (never user input). */
  readonly operation: string;
  /** Why the escalation is needed (never user input; shown in the operator log). */
  readonly reason: string;
  /** Tables written/read; must be a non-empty subset of the route's dbTables. */
  readonly tables: readonly string[];
  /**
   * "system:<purpose>" — required when the route has no session, rejected when it has one.
   * It labels the audit entry of an anonymous caller; the impersonated account is the
   * deployment's, never something a request can name.
   */
  readonly actor?: `system:${string}`;
}

/** The context's sudo: returns exactly what the elevated callback returns. */
export type SudoHandler = <T>(
  options: SudoOptions,
  fn: (elevatedDb: PolicyScopedDatabase) => Promise<T>,
) => Promise<T>;

/** The audited elevation carried by the handler context. */
export interface AuditedElevationContext {
  readonly sudo: SudoHandler;
}

/** Thrown for a malformed or nested elevation call; the route wrapper maps it to internal_error. */
export class SudoValidationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SudoValidationError";
    this.code = code;
  }
}

export interface CreateElevationContextInput {
  readonly event: FacilisRequestEvent;
  readonly db: PolicyScopedDatabase;
  readonly auth: AuthContext | null;
  /** The route's normalized permissions; the first one is recorded for context. */
  readonly permissions: readonly string[];
  /** The route's declared dbTables; `tables` must be a subset. */
  readonly dbTables: readonly string[];
  /** Deployment tenant, already resolved for the request scope. */
  readonly tenantId: string;
  /** The route's `rawSql` flag; the elevated client inherits the same exception (D-157). */
  readonly rawSql?: boolean;
  /**
   * The deployment's `system` service account, resolved at boot. `null` means the deployment
   * has none (missing row, not `is_service`, or no role): the elevation then fails closed
   * instead of acting as nobody.
   */
  readonly elevationAccount: ServiceAccount | null;
}

/** Builds the request-scoped sudo closure carried by the handler context. */
export function createElevationContext(
  input: CreateElevationContextInput,
): AuditedElevationContext {
  // An elevation inside an elevation is never allowed: the inner entry would describe the
  // outer account, and nested tables would escape the declared subset.
  let active = false;

  const runElevated = async <T>(
    id: string,
    base: Omit<SudoAuditEvent, "event" | "at">,
    account: ServiceAccount,
    fn: (elevatedDb: PolicyScopedDatabase) => Promise<T>,
  ): Promise<T> => {
    active = true;
    const startedAt = Date.now();
    // The elevated client is guarded by the elevation's own subset, not the route's: access
    // outside `options.tables` fails closed even inside the impersonated identity (D-157).
    const observed = new Set<string>();
    const guardedFn = (elevatedDb: PolicyScopedDatabase): Promise<T> =>
      fn(
        guardDatabase(elevatedDb, {
          declared: base.tables,
          allowRawSql: input.rawSql === true,
          onRelation: (relation) => observed.add(relation),
        }),
      );
    try {
      // Fail closed: a broken audit sink throws here, before the identity changes.
      writeSudoAudit({ ...base, event: "started", at: new Date().toISOString() });
      try {
        const result = await runWithServiceAccount(input.db, { account, sudoId: id }, guardedFn);
        writeSudoAudit({
          ...base,
          event: "succeeded",
          outcome: "succeeded",
          observedTables: [...observed],
          at: new Date().toISOString(),
          durationMs: Date.now() - startedAt,
        });
        return result;
      } catch (error) {
        // Canonical code only: the internal message may contain data and is not audited.
        writeSudoAudit({
          ...base,
          event: "failed",
          outcome: "failed",
          at: new Date().toISOString(),
          errorCode: error instanceof TableAccessError ? error.code : "handler_failed",
          durationMs: Date.now() - startedAt,
        });
        throw error;
      }
    } finally {
      active = false;
    }
  };

  const sudo: SudoHandler = async <T>(
    options: SudoOptions,
    fn: (elevatedDb: PolicyScopedDatabase) => Promise<T>,
  ): Promise<T> => {
    if (active) {
      throw new SudoValidationError(
        "sudo_nested",
        "A sudo elevation cannot run inside another elevation.",
      );
    }
    assertActorRule(options, input.auth);
    assertSudoOptions(options, input.dbTables);
    const account = input.elevationAccount;
    if (account === null) {
      throw new SudoValidationError(
        "sudo_account_unavailable",
        "The deployment has no service account to impersonate; the elevation is refused.",
      );
    }
    const id = globalThis.crypto.randomUUID();
    const base =
      input.auth === null
        ? anonymousAuditBase(input, options, account, id)
        : userAuditBase(input, input.auth, options, account, id);
    return runElevated(id, base, account, fn);
  };

  return { sudo };
}

/** The one-API rule: a session records its caller, an anonymous caller must name its actor. */
function assertActorRule(options: SudoOptions, auth: AuthContext | null): void {
  if (auth === null) {
    if (options.actor === undefined) {
      throw new SudoValidationError(
        "sudo_requires_actor",
        'An elevation without a session must name its actor ("system:<purpose>").',
      );
    }
    return;
  }
  if (options.actor !== undefined) {
    throw new SudoValidationError(
      "sudo_actor_not_allowed",
      "A session elevation records the caller as the actor; actor must be omitted.",
    );
  }
}

function assertSudoOptions(options: SudoOptions, dbTables: readonly string[]): void {
  if (!isNonEmptyString(options.operation)) {
    throw new SudoValidationError(
      "sudo_invalid_operation",
      "operation must be a non-empty string.",
    );
  }
  if (!isNonEmptyString(options.reason)) {
    throw new SudoValidationError("sudo_invalid_reason", "reason must be a non-empty string.");
  }
  if (!Array.isArray(options.tables) || options.tables.length === 0) {
    throw new SudoValidationError("sudo_invalid_tables", "tables must be a non-empty array.");
  }
  const declared = new Set(dbTables);
  for (const table of options.tables) {
    if (typeof table !== "string" || table.length === 0 || !declared.has(table)) {
      throw new SudoValidationError(
        "sudo_invalid_tables",
        `"${String(table)}" is not one of the route's dbTables.`,
      );
    }
  }
  if (options.actor !== undefined && !isActorLabel(options.actor)) {
    throw new SudoValidationError(
      "sudo_invalid_actor",
      'actor must be "system:<purpose>" when a route has no session.',
    );
  }
}

function isActorLabel(value: unknown): value is `system:${string}` {
  return (
    typeof value === "string" && value.startsWith("system:") && value.length > "system:".length
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
