import { and, eq, lte } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { randomToken, sha256Hex } from "../crypto.ts";
import {
  PASSKEY_CHALLENGE_TTL_MS,
  passkeyNow,
  type PasskeyDeps,
  type PasskeyPurpose,
} from "./deps.ts";
import { PasskeyError } from "./errors.ts";
import { authPasskeyChallenges } from "./tables.ts";

/**
 * Relying-party resolution and option generation (D-20261206-passkey-authentication §5, §9).
 *
 * `expectedOrigin` is the runtime public origin's URL origin (a preview base path is irrelevant
 * to WebAuthn), `rpID` is the configured value or that origin's hostname, and
 * `auth.passkeys.origins` extends the accepted set. An rpID that is neither the host nor a
 * parent domain of it would reject every browser response, so it fails as a misconfiguration.
 */

export interface PasskeyRelyingParty {
  /** The origin the options were generated for; the first expected origin. */
  readonly origin: string;
  readonly rpID: string;
  /** Every origin a response may legitimately carry (origin + configured extras). */
  readonly expectedOrigins: readonly string[];
}

export interface PasskeyCredentialDescriptor {
  readonly credentialId: string;
  readonly transports: readonly string[] | null;
}

export interface PasskeyOptionsResult<T> {
  readonly options: T;
  /** The cookie value; the row key is its sha256 and never leaves the server. */
  readonly challengeId: string;
}

// A bare DNS hostname; the config schema already rejects paths and ports, this re-checks the
// value derived from publicOrigin so a broken deployment fails before generating options.
const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const CHALLENGE_ID_PATTERN = /^[0-9a-f]{64}$/;

/** The URL origin of an http(s) URL; a path is discarded on purpose. */
function httpOrigin(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.origin;
}

export function resolvePasskeyRelyingParty(
  deps: Pick<PasskeyDeps, "config" | "publicOrigin">,
): PasskeyRelyingParty {
  const origin = httpOrigin(deps.publicOrigin);
  if (origin === null) {
    throw new PasskeyError("passkey_misconfigured", "FACILIS_PUBLIC_ORIGIN is not an http(s) URL");
  }
  const hostname = new URL(origin).hostname.toLowerCase();
  const rpID = (deps.config.rpId ?? hostname).toLowerCase();
  if (!HOSTNAME_PATTERN.test(rpID)) {
    throw new PasskeyError("passkey_misconfigured", "auth.passkeys.rpId is not a bare hostname");
  }
  if (hostname !== rpID && !hostname.endsWith(`.${rpID}`)) {
    throw new PasskeyError(
      "passkey_misconfigured",
      `auth.passkeys.rpId "${rpID}" is neither the origin host nor a parent of it`,
    );
  }

  const expectedOrigins: string[] = [origin];
  for (const candidate of deps.config.origins) {
    const normalized = httpOrigin(candidate);
    if (normalized === null) {
      throw new PasskeyError(
        "passkey_misconfigured",
        "auth.passkeys.origins contains a value that is not an http(s) origin",
      );
    }
    if (!expectedOrigins.includes(normalized)) expectedOrigins.push(normalized);
  }
  return { origin, rpID, expectedOrigins };
}

interface IssueChallengeInput {
  readonly userId: string | null;
  readonly purpose: PasskeyPurpose;
  readonly challenge: string;
}

/**
 * Stores one single-use attempt. Expired rows of the same purpose are purged first: the table
 * then stays proportional to the ceremonies in flight, without a background sweeper.
 */
async function issueChallenge(
  db: PolicyScopedDatabase,
  input: IssueChallengeInput,
  now: Date,
): Promise<string> {
  await db
    .delete(authPasskeyChallenges)
    .where(
      and(
        eq(authPasskeyChallenges.purpose, input.purpose),
        lte(authPasskeyChallenges.expiresAt, now),
      ),
    );
  const challengeId = await sha256Hex(randomToken(32));
  await db.insert(authPasskeyChallenges).values({
    id: challengeId,
    userId: input.userId,
    purpose: input.purpose,
    challenge: input.challenge,
    createdAt: now,
    expiresAt: new Date(now.getTime() + PASSKEY_CHALLENGE_TTL_MS),
  });
  return challengeId;
}

export interface RegistrationOptionsInput {
  readonly userId: string;
  readonly email: string;
  /** `register` from a session, `recover` when a recovery code proved the account. */
  readonly purpose: Extract<PasskeyPurpose, "register" | "recover">;
  readonly credentials: readonly PasskeyCredentialDescriptor[];
}

/** Registration options: attestation none, resident key and UV preferred, existing keys excluded. */
export async function createRegistrationOptions(
  deps: PasskeyDeps,
  db: PolicyScopedDatabase,
  input: RegistrationOptionsInput,
): Promise<PasskeyOptionsResult<PublicKeyCredentialCreationOptionsJSON>> {
  const relyingParty = resolvePasskeyRelyingParty(deps);
  const options = await generateRegistrationOptions({
    rpName: deps.config.rpName,
    rpID: relyingParty.rpID,
    userName: input.email,
    userID: new TextEncoder().encode(input.userId),
    attestationType: "none",
    excludeCredentials: input.credentials.map((credential) => ({
      id: credential.credentialId,
      ...(credential.transports === null ? {} : { transports: [...credential.transports] }),
    })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
    // The browser prompt may stay open as long as the server keeps the attempt.
    timeout: PASSKEY_CHALLENGE_TTL_MS,
  });
  const challengeId = await issueChallenge(
    db,
    { userId: input.userId, purpose: input.purpose, challenge: options.challenge },
    passkeyNow(deps),
  );
  return { options, challengeId };
}

/**
 * Authentication options for a discoverable credential: the account is unknown until the
 * assertion arrives, so `allowCredentials` is empty and the row is bound to no user.
 */
export async function createAuthenticationOptions(
  deps: PasskeyDeps,
  db: PolicyScopedDatabase,
): Promise<PasskeyOptionsResult<PublicKeyCredentialRequestOptionsJSON>> {
  const relyingParty = resolvePasskeyRelyingParty(deps);
  const options = await generateAuthenticationOptions({
    rpID: relyingParty.rpID,
    allowCredentials: [],
    userVerification: "preferred",
    timeout: PASSKEY_CHALLENGE_TTL_MS,
  });
  const challengeId = await issueChallenge(
    db,
    { userId: null, purpose: "login", challenge: options.challenge },
    passkeyNow(deps),
  );
  return { options, challengeId };
}

export interface ConsumeChallengeInput {
  readonly challengeId: string | null;
  readonly purpose: PasskeyPurpose;
  /** The authenticated user for `register`; omitted when the challenge itself names it. */
  readonly userId?: string;
}

export interface ConsumedChallenge {
  readonly challenge: string;
  readonly userId: string | null;
}

/**
 * Reads and DELETES the attempt, so a replay finds no row even when the first call failed
 * verification; the expiry check runs after the delete for the same reason. A row whose purpose
 * or bound user does not match is not consumable: that is what stops a login challenge from
 * authorising a registration, or one user's recovery from registering another's credential.
 */
export async function consumePasskeyChallenge(
  deps: PasskeyDeps,
  db: PolicyScopedDatabase,
  input: ConsumeChallengeInput,
): Promise<ConsumedChallenge> {
  if (input.challengeId === null || !CHALLENGE_ID_PATTERN.test(input.challengeId)) {
    throw new PasskeyError("passkey_challenge_invalid");
  }
  const rows = await db
    .select({
      userId: authPasskeyChallenges.userId,
      purpose: authPasskeyChallenges.purpose,
      challenge: authPasskeyChallenges.challenge,
      expiresAt: authPasskeyChallenges.expiresAt,
    })
    .from(authPasskeyChallenges)
    .where(eq(authPasskeyChallenges.id, input.challengeId))
    .limit(1);
  const row = rows[0];
  if (row === undefined) throw new PasskeyError("passkey_challenge_invalid");

  await db.delete(authPasskeyChallenges).where(eq(authPasskeyChallenges.id, input.challengeId));

  if (row.purpose !== input.purpose) throw new PasskeyError("passkey_challenge_invalid");
  if (input.purpose === "login") {
    if (row.userId !== null) throw new PasskeyError("passkey_challenge_invalid");
  } else {
    if (row.userId === null) throw new PasskeyError("passkey_challenge_invalid");
    if (input.userId !== undefined && row.userId !== input.userId) {
      throw new PasskeyError("passkey_challenge_invalid");
    }
  }
  if (row.expiresAt.getTime() <= passkeyNow(deps).getTime()) {
    throw new PasskeyError("passkey_challenge_expired");
  }
  return { challenge: row.challenge, userId: row.userId };
}
