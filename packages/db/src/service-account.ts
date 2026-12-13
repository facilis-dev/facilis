/**
 * A service account as the audited elevation needs it (D-20261212-sudo-impersonates-a-service-account-instead-of-a-database-role).
 *
 * The runtime has one Postgres identity (`facilis_app`); an elevation impersonates one of
 * these rows by pointing the session GUCs at it, so the account is exactly what the policies
 * will see: an identity, its roles and the permissions those roles expand to. It is resolved
 * once at boot (the rows are seeded by the release artifact) and never built from a request.
 */
export interface ServiceAccount {
  /** `users.id` of the `is_service` row. Never a role name. */
  readonly userId: string;
  /** Canonical email: the stable handle the seed and the boot resolution agree on. */
  readonly email: string;
  /** Roles from `user_roles`; the elevation's effective roles, in a stable order. */
  readonly roles: readonly string[];
  /** `expandRoles(roles)`; `app.permissions` inside the block, so definer views work. */
  readonly permissions: readonly string[];
}
