import { and, eq } from "drizzle-orm";
import {
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  type WebAuthnCredential,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type { PolicyScopedDatabase } from "@facilis.dev/db";

import { users, type UserRow } from "../tables.ts";
import {
  PASSKEY_LOGIN_TABLES,
  PASSKEY_RECOVERY_TABLES,
  passkeyNow,
  runPasskeySystem,
  type PasskeyDeps,
} from "./deps.ts";
import { PasskeyError } from "./errors.ts";
import { consumePasskeyChallenge, resolvePasskeyRelyingParty } from "./options.ts";
import { authPasskeys, type AuthPasskeyRow } from "./tables.ts";

/**
 * Signature verification and credential writes (D-20261206-passkey-authentication §6, §7).
 *
 * `expectedOrigin` carries every accepted origin (the deployment origin plus
 * `auth.passkeys.origins`) and `expectedRPID` the resolved relying party; the library enforces
 * both. Registration always accepts `requireUserVerification: false`; authentication requires UV
 * exactly when the passkey is the account's only credential (§7).
 */

export interface VerifyRegistrationInput {
  readonly userId: string;
  readonly challengeId: string | null;
  readonly response: RegistrationResponseJSON;
  readonly label?: string;
}

export interface VerifyRecoveryRegistrationInput {
  readonly challengeId: string | null;
  readonly response: RegistrationResponseJSON;
  readonly label?: string;
}

export interface VerifyAuthenticationInput {
  readonly challengeId: string | null;
  readonly response: AuthenticationResponseJSON;
}

export interface VerifiedPasskeyLogin {
  readonly user: UserRow;
  readonly credential: AuthPasskeyRow;
}

export interface VerifiedPasskeyRecovery {
  readonly user: UserRow;
  readonly credential: AuthPasskeyRow;
}

/** The stored JSON array, or null when the browser reported no transports. */
export function parseTransports(value: string | null): readonly string[] | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return null;
    const transports = parsed.filter(
      (entry): entry is string => typeof entry === "string" && entry.length > 0,
    );
    return transports.length === 0 ? null : transports;
  } catch {
    return null;
  }
}

function serializeTransports(transports: readonly string[] | undefined): string | null {
  if (transports === undefined || transports.length === 0) return null;
  return JSON.stringify(transports);
}

/** Builds the verifier input the library expects: base64url id, COSE bytes, counter, transports. */
export function toWebAuthnCredential(credential: AuthPasskeyRow): WebAuthnCredential {
  const transports = parseTransports(credential.transports);
  return {
    id: credential.credentialId,
    publicKey: isoBase64URL.toBuffer(credential.publicKey),
    counter: credential.counter,
    ...(transports === null ? {} : { transports: [...transports] }),
  };
}

/** A label is display-only: trimmed, and an empty value is stored as null. */
function normalizeLabel(label: string | undefined): string | null {
  if (label === undefined) return null;
  const trimmed = label.trim();
  return trimmed.length === 0 ? null : trimmed;
}

async function verifyAttestation(
  deps: PasskeyDeps,
  challenge: string,
  response: RegistrationResponseJSON,
) {
  const relyingParty = resolvePasskeyRelyingParty(deps);
  let result: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
  try {
    result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: [...relyingParty.expectedOrigins],
      expectedRPID: relyingParty.rpID,
      requireUserVerification: false,
    });
  } catch (error) {
    throw new PasskeyError("passkey_verification_failed", undefined, { cause: error });
  }
  if (!result.verified) throw new PasskeyError("passkey_verification_failed");
  return result.registrationInfo;
}

async function insertVerifiedCredential(
  deps: PasskeyDeps,
  db: PolicyScopedDatabase,
  input: {
    readonly userId: string;
    readonly challenge: string;
    readonly response: RegistrationResponseJSON;
    readonly label: string | undefined;
  },
): Promise<AuthPasskeyRow> {
  const info = await verifyAttestation(deps, input.challenge, input.response);
  const credentialId = info.credential.id;
  const existing = await db
    .select({ id: authPasskeys.id })
    .from(authPasskeys)
    .where(eq(authPasskeys.credentialId, credentialId))
    .limit(1);
  // The credential id is globally unique, so the same authenticator cannot be silently linked
  // to a second account either.
  if (existing[0] !== undefined) throw new PasskeyError("passkey_credential_exists");

  const now = passkeyNow(deps);
  const inserted = await db
    .insert(authPasskeys)
    .values({
      userId: input.userId,
      credentialId,
      // base64url of the COSE key bytes: the column stays text and the verifier decodes it.
      publicKey: isoBase64URL.fromBuffer(info.credential.publicKey),
      counter: info.credential.counter,
      transports: serializeTransports(input.response.response.transports),
      aaguid: info.aaguid.length === 0 ? null : info.aaguid,
      label: normalizeLabel(input.label),
      createdAt: now,
      lastUsedAt: null,
    })
    .returning();
  const row = inserted[0];
  if (row === undefined) {
    throw new PasskeyError("passkey_internal_error", "credential insert returned no row");
  }
  return row;
}

/** Verifies an authenticated registration and stores the credential for that same user. */
export async function verifyPasskeyRegistration(
  deps: PasskeyDeps,
  db: PolicyScopedDatabase,
  input: VerifyRegistrationInput,
): Promise<AuthPasskeyRow> {
  const consumed = await consumePasskeyChallenge(deps, db, {
    challengeId: input.challengeId,
    purpose: "register",
    userId: input.userId,
  });
  const userId = consumed.userId;
  // consume rejects a register challenge without a bound user; the guard keeps the type honest.
  if (userId === null) throw new PasskeyError("passkey_challenge_invalid");
  return insertVerifiedCredential(deps, db, {
    userId,
    challenge: consumed.challenge,
    response: input.response,
    label: input.label,
  });
}

/**
 * The recovery ceremony: the challenge names the account (a recovery code proved it at
 * `/recover/options`), so the new credential is inserted, passkey-only is turned off and the
 * caller may create a session.
 */
export async function verifyPasskeyRecovery(
  deps: PasskeyDeps,
  input: VerifyRecoveryRegistrationInput,
): Promise<VerifiedPasskeyRecovery> {
  return runPasskeySystem(
    deps,
    "auth:passkey:recover:verify",
    PASSKEY_RECOVERY_TABLES,
    async (db) => {
      const consumed = await consumePasskeyChallenge(deps, db, {
        challengeId: input.challengeId,
        purpose: "recover",
      });
      const userId = consumed.userId;
      if (userId === null) throw new PasskeyError("passkey_challenge_invalid");
      const credential = await insertVerifiedCredential(deps, db, {
        userId,
        challenge: consumed.challenge,
        response: input.response,
        label: input.label,
      });
      const updated = await db
        .update(users)
        .set({ passkeyOnly: false })
        .where(eq(users.id, userId))
        .returning();
      const user = updated[0];
      if (user === undefined) throw new PasskeyError("passkey_user_not_found");
      return { user, credential };
    },
  );
}

/** Verifies a discoverable-credential assertion; a counter that does not advance is a replay. */
export async function verifyPasskeyLogin(
  deps: PasskeyDeps,
  input: VerifyAuthenticationInput,
): Promise<VerifiedPasskeyLogin> {
  return runPasskeySystem(deps, "auth:passkey:login:verify", PASSKEY_LOGIN_TABLES, async (db) => {
    const consumed = await consumePasskeyChallenge(deps, db, {
      challengeId: input.challengeId,
      purpose: "login",
    });
    const rows = await db
      .select({ credential: authPasskeys, user: users })
      .from(authPasskeys)
      .innerJoin(users, eq(authPasskeys.userId, users.id))
      .where(eq(authPasskeys.credentialId, input.response.id))
      .limit(1);
    const found = rows[0];
    if (found === undefined) throw new PasskeyError("passkey_credential_unknown");

    const relyingParty = resolvePasskeyRelyingParty(deps);
    let verified: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      verified = await verifyAuthenticationResponse({
        response: input.response,
        expectedChallenge: consumed.challenge,
        expectedOrigin: [...relyingParty.expectedOrigins],
        expectedRPID: relyingParty.rpID,
        credential: toWebAuthnCredential(found.credential),
        // The strict posture applies exactly where the passkey is the only credential (§7).
        requireUserVerification: found.user.passkeyOnly,
      });
    } catch (error) {
      throw new PasskeyError("passkey_verification_failed", undefined, { cause: error });
    }
    if (!verified.verified) throw new PasskeyError("passkey_verification_failed");

    const { newCounter } = verified.authenticationInfo;
    // A counter that did not advance (or reset) is a cloned authenticator's signature; a
    // stateless authenticator that always reports 0 is allowed.
    if (newCounter <= found.credential.counter && found.credential.counter > 0) {
      throw new PasskeyError(
        "passkey_verification_failed",
        "authenticator counter did not advance",
      );
    }

    const updated = await db
      .update(authPasskeys)
      .set({ counter: newCounter, lastUsedAt: passkeyNow(deps) })
      .where(and(eq(authPasskeys.id, found.credential.id), eq(authPasskeys.userId, found.user.id)))
      .returning();
    const credential = updated[0];
    if (credential === undefined) {
      throw new PasskeyError("passkey_internal_error", "credential update returned no row");
    }
    return { user: found.user, credential };
  });
}
