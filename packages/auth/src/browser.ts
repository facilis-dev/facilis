/**
 * `@facilis.dev/auth/browser`: the browser half of WebAuthn — the registration and
 * authentication helpers and their response types — re-exported from the package's own
 * `@simplewebauthn/browser` dependency
 * (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).
 *
 * The server half stays in the root entry, so a client module never pulls
 * `@simplewebauthn/server`, the db or the session middleware into its bundle (SPEC §5.3).
 */
export * from "@simplewebauthn/browser";
