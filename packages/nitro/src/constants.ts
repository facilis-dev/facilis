/** Paths served by @facilis.dev/nitro; shared by the Nitro module and the runtime routes. */
export const OPENAPI_FACADE_ROUTE = "/_openapi.json";
/** Where Nitro's own generated spec is kept intact (dev-only internal route). */
export const NATIVE_OPENAPI_ROUTE = "/__facilis/openapi.json";
export const MANIFEST_ROUTE = "/__facilis/manifest";
export const MANIFEST_REVISION_ROUTE = "/__facilis/manifest/revision";
/** Dev-only liveness probe for the headless gates; production uses PROBE_ROUTE. */
export const HEALTH_ROUTE = "/__facilis/health";
/** Production liveness probe (SPEC §6.11, D-20261218-framework-probe-and-openapi-path). */
export const PROBE_ROUTE = "/__facilis/probe";
/** Live schema introspection for the Entity Explorer (SPEC §6.3/§11.4). */
export const DEV_SCHEMA_ROUTE = "/__facilis/dev/schema";
/** Read-only SQL console for the Data Explorer (SPEC §11.2, D-097). */
export const DEV_QUERY_ROUTE = "/__facilis/dev/query";
/** Create/replace a security_invoker view from the query console (D-097). */
export const DEV_VIEW_ROUTE = "/__facilis/dev/view";
/** The declared security surface, same bytes as the build artifact (D-226, #235). */
export const SECURITY_SURFACE_ROUTE = "/__facilis/security-surface.json";
/**
 * Framework-owned SSO namespace (D-120): providers, start and callback (GET/POST for the SAML
 * ACS) are one handler, registered in dev and production. Reserved to the framework; an app
 * keeps its own login/register routes.
 */
export const SSO_ROUTE = "/api/auth/sso/**";
/**
 * Framework-owned passkey (WebAuthn) namespace (D-20261206-passkey-authentication): credentials,
 * registration, discoverable login, passkey-only and recovery are one handler, registered in dev
 * and production like SSO. Reserved to the framework; an app only adds UI.
 */
export const PASSKEY_ROUTE = "/api/auth/passkey/**";
/**
 * Framework-owned TOTP second-factor namespace
 * (D-20261211-totp-is-the-second-factor-for-password-logins): enrollment, status, disable and the
 * password-login challenge steps are one handler, registered in dev and production like SSO and
 * passkeys. Reserved to the framework; an app only adds UI.
 */
export const TOTP_ROUTE = "/api/auth/totp/**";
/**
 * Framework-owned OAuth2 client-credentials token endpoint (v3a), registered in every
 * environment; it answers not_found when auth.apiClients is disabled.
 */
export const TOKEN_ROUTE = "/api/auth/token";
/**
 * Framework-owned production telemetry ingestion (SPEC §6.10/§8.8, D-203), the named
 * exception to invariant 1. Registered in every environment like SSO/token; the handler
 * answers 404 unless the deploy switch enables telemetry in a production boot. The dev-only
 * 404 guards are per-route, so this production surface is not caught by them (invariant 6).
 */
export const TELEMETRY_TRACES_ROUTE = "/__facilis/telemetry/v1/traces";
