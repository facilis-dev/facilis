import type { PasskeyEnforcement } from "../passkeys/deps.ts";
import type { FetchLike, SsoAudit, SystemRunner } from "./contracts.ts";
import type { OidcDeps } from "./oidc.ts";
import type { SsoConfigLike } from "./providers.ts";
import type { SamlValidatorFactory } from "./saml.ts";

/**
 * The dependencies of one SSO flow (D-120), split from login.ts so the protocol module stays
 * under the production file limit. The interface is the route's injection seam: the nitro
 * runtime builds it from config, the session store and the test doubles.
 */
export interface SsoFlowDeps {
  /** `config.auth.sso` after defaults. */
  readonly sso: SsoConfigLike;
  /** `config.auth.defaultRole`: the role a provisioned user gets without a provider override. */
  readonly defaultRole: string;
  /** `config.auth.verification.enabled`: allows the SSO identity to claim a pending account. */
  readonly verificationEnabled: boolean;
  /** `config.auth.passkeys.enabled`: a passkey-only account refuses SSO (D-20261206 §8). */
  readonly passkeysEnabled?: boolean;
  /** `config.auth.passkeys.enforcement`: widens the SSO refusal (D-20261207). */
  readonly passkeyEnforcement?: PasskeyEnforcement;
  /** Deployment origin (`FACILIS_PUBLIC_ORIGIN` or the request origin), no trailing slash. */
  readonly publicOrigin: string;
  readonly system: SystemRunner;
  readonly audit: SsoAudit;
  readonly fetch?: FetchLike;
  readonly now?: () => number;
  readonly environment?: Readonly<Record<string, string | undefined>>;
  /** Diagnostic line for an unusable provider; must never receive a secret value. */
  readonly warn?: (message: string, data: Record<string, unknown>) => void;
  /** Test seam for discovery/JWKS; defaults to the flow's fetch/now. */
  readonly oidc?: OidcDeps;
  /** Test seam for the lazily imported SAML validator. */
  readonly samlValidatorFactory?: SamlValidatorFactory;
}
