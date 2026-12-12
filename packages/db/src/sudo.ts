/**
 * Audited sudo (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role):
 * run a block of code in the current transaction as a service account.
 *
 * The runtime has ONE Postgres identity, so the elevation cannot be a role switch. It is an
 * impersonation: the session GUCs (`app.user_id`, `app.roles`, `app.permissions`) are pointed
 * at a service account inside a SAVEPOINT, and RLS then evaluates exactly as it would for a
 * user with those roles. The elevated power is therefore a policy decision — a policy that
 * ignores `app.roles` is not widened by an elevation — and a system-only table stays
 * unreachable, because impersonation adds no table grant.
 *
 * Every escalation is recorded on the append-only audit sink first (fail closed), then in
 * the SAVEPOINT, so a crash between entries leaves a visible trace instead of a silent one.
 */

import { sql } from "drizzle-orm";

import type { FacilisDb } from "./client.ts";
import type { PolicyScopedDatabase } from "./policy.ts";
import { newSudoId, writeSudoAudit } from "./sudo-audit.ts";
import type { ServiceAccount } from "./service-account.ts";
import { guardDatabase, TableAccessError } from "./table-guard.ts";

/** GUC carrying the audit call id while a sudo block runs. Not a provenance column. */
export const SUDO_ID_GUC = "app.sudo_id";

export interface RunWithServiceAccountOptions {
  /** The account whose identity the block runs under. */
  readonly account: ServiceAccount;
  /** Audit call id, exposed as app.sudo_id for correlation inside the block. */
  readonly sudoId: string;
}

/** The identity GUCs an elevation rewrites, plus the audit id. */
interface IdentitySnapshot {
  readonly userId: string;
  readonly roles: string;
  readonly permissions: string;
  readonly sudoId: string;
}

/**
 * Runs `fn` in a SAVEPOINT of the current transaction as `account`.
 *
 * The previous identity is read first and restored in a `finally`: `set_config(…, true)` is
 * transaction-local, so it survives a savepoint release and the rest of the request would
 * otherwise keep the elevated identity. On a thrown callback the savepoint rollback already
 * undoes the writes; the restore only matters on the success path.
 */
export async function runWithServiceAccount<T>(
  db: PolicyScopedDatabase,
  options: RunWithServiceAccountOptions,
  fn: (elevatedDb: PolicyScopedDatabase) => Promise<T>,
): Promise<T> {
  assertServiceAccount(options.account);
  return db.transaction(async (tx) => {
    const previous = await readIdentity(tx);
    await applyIdentity(tx, options.account, options.sudoId);
    // On the success path the savepoint is released, so the GUCs must be put back explicitly.
    // On a thrown callback the driver rolls back to the savepoint instead, which already undoes
    // the `set_config` calls: restoring there would run on an aborted transaction and mask the
    // real error.
    const result = await fn(tx);
    await restoreIdentity(tx, previous);
    return result;
  });
}

export interface RunAsServiceAccountOptions {
  /** The account the attempt runs as: the job privilege, not the caller's. */
  readonly account: ServiceAccount;
  /** Audit actor label for a job/CLI caller, e.g. "system:job:nightly-reindex". */
  readonly actor: `system:${string}`;
  readonly operation: string;
  readonly reason: string;
  /**
   * The job's declared tables and views (SQL names), possibly empty. The elevated client is
   * guarded by this declaration, not by whatever the account happens to reach (D-157).
   */
  readonly dbTables: readonly string[];
  /** Explicit exception for raw SQL inside the job (D-157); default false. */
  readonly rawSql?: boolean;
  /** Correlation id when the job was triggered by a request. */
  readonly requestId?: string;
}

/**
 * Runs `fn` in its own transaction as `account`, audited like `ctx.sudo`, and returns its
 * result. This is the job/CLI counterpart of the route context's sudo: the job actor is the
 * label, the privilege is the `jobs` account.
 */
export async function runAsServiceAccount<T>(
  db: FacilisDb,
  options: RunAsServiceAccountOptions,
  fn: (elevatedDb: PolicyScopedDatabase) => Promise<T>,
): Promise<T> {
  assertRunOptions(options);
  const id = newSudoId();
  const startedAt = Date.now();
  // Relations the guarded client actually reached; only declared ones can get this far.
  const observed = new Set<string>();
  const base = {
    id,
    actor: options.actor,
    roles: options.account.roles,
    serviceUserId: options.account.userId,
    operation: options.operation,
    reason: options.reason,
    tables: options.dbTables,
    ...(options.requestId === undefined ? {} : { requestId: options.requestId }),
  };
  writeSudoAudit({ ...base, event: "started", at: new Date().toISOString() });

  try {
    const result = await db.db.transaction((tx) =>
      runWithServiceAccount(tx, { account: options.account, sudoId: id }, (elevatedDb) =>
        fn(
          guardDatabase(elevatedDb, {
            declared: options.dbTables,
            allowRawSql: options.rawSql === true,
            onRelation: (relation) => observed.add(relation),
          }),
        ),
      ),
    );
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
    // Canonical code only: the internal message may name the relation, which is not audited.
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
}

const READ_IDENTITY_SQL = sql`
  select
    coalesce(current_setting('app.user_id', true), '') as user_id,
    coalesce(current_setting('app.roles', true), '') as roles,
    coalesce(current_setting('app.permissions', true), '') as permissions,
    coalesce(current_setting('app.sudo_id', true), '') as sudo_id
`;

async function readIdentity(db: PolicyScopedDatabase): Promise<IdentitySnapshot> {
  const result = await db.execute(READ_IDENTITY_SQL);
  const row = (result.rows[0] ?? {}) as Record<string, unknown>;
  return {
    userId: String(row["user_id"] ?? ""),
    roles: String(row["roles"] ?? ""),
    permissions: String(row["permissions"] ?? ""),
    sudoId: String(row["sudo_id"] ?? ""),
  };
}

/** One round trip: every GUC travels as a set_config parameter, never as SQL text. */
async function applyIdentity(
  db: PolicyScopedDatabase,
  account: ServiceAccount,
  sudoId: string,
): Promise<void> {
  await db.execute(sql`
    select
      set_config('app.user_id', ${account.userId}, true),
      set_config('app.roles', ${JSON.stringify(account.roles)}, true),
      set_config('app.permissions', ${JSON.stringify(account.permissions)}, true),
      set_config('app.sudo_id', ${sudoId}, true)
  `);
}

async function restoreIdentity(
  db: PolicyScopedDatabase,
  previous: IdentitySnapshot,
): Promise<void> {
  await db.execute(sql`
    select
      set_config('app.user_id', ${previous.userId}, true),
      set_config('app.roles', ${previous.roles}, true),
      set_config('app.permissions', ${previous.permissions}, true),
      set_config('app.sudo_id', ${previous.sudoId}, true)
  `);
}

/**
 * Rejects an elevation into something that is not an account: an empty id would silently
 * impersonate nobody, and a non-list role set would produce invalid JSON in the GUC.
 */
export function assertServiceAccount(account: ServiceAccount): void {
  if (typeof account.userId !== "string" || account.userId.length === 0) {
    throw new Error("sudo_invalid_account: the service account has no user id.");
  }
  if (typeof account.email !== "string" || account.email.length === 0) {
    throw new Error("sudo_invalid_account: the service account has no email.");
  }
  if (!isStringList(account.roles)) {
    throw new Error("sudo_invalid_account: roles must be an array of non-empty strings.");
  }
  if (!isStringList(account.permissions)) {
    throw new Error("sudo_invalid_account: permissions must be an array of non-empty strings.");
  }
}

/**
 * Rejects a job call that could not produce a meaningful audit entry.
 *
 * An empty `dbTables` list is deliberately allowed here (D-107): a job may declare that it
 * touches no relation, and it is the only caller permitted to do so — `ctx.sudo` still
 * rejects an empty subset in @facilis.dev/core. The declaration is enforced by the guard.
 */
function assertRunOptions(options: RunAsServiceAccountOptions): void {
  assertServiceAccount(options.account);
  if (typeof options.actor !== "string" || !options.actor.startsWith("system:")) {
    throw new Error('sudo_invalid_actor: actor must be "system:<job>" for a system run.');
  }
  if (typeof options.operation !== "string" || options.operation.trim().length === 0) {
    throw new Error("sudo_invalid_operation: operation must be a non-empty string.");
  }
  if (typeof options.reason !== "string" || options.reason.trim().length === 0) {
    throw new Error("sudo_invalid_reason: reason must be a non-empty string.");
  }
  if (!isStringList(options.dbTables)) {
    throw new Error(
      "sudo_invalid_dbTables: dbTables must be an array of non-empty strings (possibly empty).",
    );
  }
  if (options.rawSql !== undefined && typeof options.rawSql !== "boolean") {
    throw new Error("sudo_invalid_rawSql: rawSql must be a boolean when present.");
  }
}

/**
 * An array of non-empty strings, possibly empty: a job that declares no relation still
 * produces a valid audit entry (D-107), and a service account may carry no role (the boot
 * check, not this module, refuses that).
 */
function isStringList(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((entry): entry is string => typeof entry === "string" && entry.length > 0)
  );
}
