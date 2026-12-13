import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { runWithPolicyScope, type FacilisDb, type PolicyScopedDatabase } from "@facilis.dev/db";

import { hashPassword } from "../password.ts";
import type { SsoAudit } from "../sso/contracts.ts";
import { SsoError } from "../sso/errors.ts";
import { resolveIdentity } from "../sso/identity.ts";
import { users } from "../tables.ts";
import { createAuthTestDb } from "../test-support.ts";
import {
  activatePasskeyOnly,
  countPasskeyCredentials,
  createAuthenticationOptions,
  createRegistrationOptions,
  deletePasskeyCredential,
  disablePasskeyOnly,
  hashRecoveryCode,
  issueRecoveryEmailToken,
  listPasskeyCredentials,
  loadPasskeyDescriptors,
  passwordLoginAllowed,
  PASSKEY_RECOVERY_EMAIL_TTL_MS,
  renamePasskeyCredential,
  startEmailPasskeyRecovery,
  startPasskeyRecovery,
  verifyPasskeyLogin,
  verifyPasskeyRecovery,
  verifyPasskeyRegistration,
  type PasskeyDeps,
} from "./index.ts";
import { authPasskeyRecoveryCodes, authPasskeys } from "./tables.ts";
import { SoftwareAuthenticator } from "./test-support.ts";

const TENANT_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const ORIGIN = "https://app.example.com";
const EMAIL = "user@example.com";
const CODE_PATTERN = /^[0-9abcdefghjkmnpqrstvwxyz]{5}-[0-9abcdefghjkmnpqrstvwxyz]{5}$/;
const noSsoAudit: SsoAudit = () => undefined;

let db: FacilisDb;
let system: PasskeyDeps["system"];
let clock: Date;
/** The signed-in identity the tightened users policy requires in the scope. */
let actorId: string;

function deps(overrides: Partial<PasskeyDeps> = {}): PasskeyDeps {
  return {
    config: {
      enabled: true,
      rpName: "Facilis test",
      rpId: undefined,
      origins: [],
      enforcement: "off",
    },
    publicOrigin: ORIGIN,
    db: db.db,
    system,
    now: () => clock,
    ...overrides,
  };
}

/** Runs one ceremony step the way a request does: as the app role, with an identity in scope. */
function scoped<T>(fn: (scopedDb: PolicyScopedDatabase) => Promise<T>): Promise<T> {
  return runWithPolicyScope(db, { tenantId: TENANT_ID, userId: actorId }, fn);
}

interface UserFixture {
  readonly password?: string;
  readonly passkeyOnly?: boolean;
}

async function insertUser(email: string, options: UserFixture = {}): Promise<string> {
  const [row] = await db.db
    .insert(users)
    .values({
      email,
      tenantId: TENANT_ID,
      passwordHash: options.password === undefined ? null : await hashPassword(options.password),
      passkeyOnly: options.passkeyOnly ?? false,
    })
    .returning({ id: users.id });
  if (row === undefined) throw new Error("failed to insert user fixture");
  return row.id;
}

async function userState(userId: string) {
  const rows = await db.db
    .select({ passkeyOnly: users.passkeyOnly })
    .from(users)
    .where(eq(users.id, userId));
  return rows[0];
}

async function registerPasskey(
  authenticator: SoftwareAuthenticator,
  user: { readonly id: string; readonly email: string },
  label = "Laptop",
) {
  const d = deps();
  const issued = await scoped(async (scopedDb) => {
    const credentials = await loadPasskeyDescriptors(scopedDb, user.id);
    return createRegistrationOptions(d, scopedDb, {
      userId: user.id,
      email: user.email,
      purpose: "register",
      credentials,
    });
  });
  const response = await authenticator.register({ options: issued.options, origin: ORIGIN });
  const credential = await scoped((scopedDb) =>
    verifyPasskeyRegistration(d, scopedDb, {
      userId: user.id,
      challengeId: issued.challengeId,
      response,
      label,
    }),
  );
  return { ...issued, response, credential };
}

async function issueLogin() {
  const d = deps();
  return scoped((scopedDb) => createAuthenticationOptions(d, scopedDb));
}

async function loginWith(authenticator: SoftwareAuthenticator) {
  const d = deps();
  const issued = await issueLogin();
  const response = await authenticator.authenticate({ options: issued.options, origin: ORIGIN });
  const result = await verifyPasskeyLogin(d, { challengeId: issued.challengeId, response });
  return { ...issued, response, result };
}

function activate(userId: string, password?: string) {
  return scoped((scopedDb) =>
    activatePasskeyOnly(scopedDb, {
      userId,
      ...(password === undefined ? {} : { password }),
    }),
  );
}

function disable(userId: string, input: { password?: string; recoveryCode?: string }) {
  return scoped((scopedDb) => disablePasskeyOnly(scopedDb, { userId, ...input }));
}

beforeAll(async () => {
  db = await createAuthTestDb();
  system = (_options, fn) => runWithPolicyScope(db, { tenantId: TENANT_ID, userId: actorId }, fn);
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  clock = new Date("2026-12-06T12:00:00.000Z");
  // Every test starts from an empty user table; credentials, challenges and codes cascade.
  await db.db.delete(users);
  const [actor] = await db.db
    .insert(users)
    .values({ email: "system@facilis.invalid", tenantId: TENANT_ID, isService: true })
    .returning({ id: users.id });
  if (actor === undefined) throw new Error("failed to insert the actor fixture");
  actorId = actor.id;
});

describe("passkey registration and login", () => {
  it("registers a credential and authenticates with it", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    const registered = await registerPasskey(authenticator, { id: userId, email: EMAIL });

    expect(registered.credential).toMatchObject({
      userId,
      label: "Laptop",
      counter: 0,
      aaguid: "00000000-0000-0000-0000-000000000000",
      transports: JSON.stringify(["internal"]),
    });
    // The COSE key is stored as base64url text, never as raw bytes.
    expect(registered.credential.publicKey).toMatch(/^[A-Za-z0-9_-]+$/);

    const signedIn = await loginWith(authenticator);
    expect(signedIn.result.user.id).toBe(userId);
    expect(signedIn.result.credential.counter).toBe(1);
    expect(signedIn.result.credential.lastUsedAt).toEqual(clock);

    const listed = await listPasskeyCredentials(db.db, userId);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ label: "Laptop", transports: ["internal"] });
  });

  it("rejects a replayed challenge", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    await registerPasskey(authenticator, { id: userId, email: EMAIL });

    const d = deps();
    const issued = await issueLogin();
    const response = await authenticator.authenticate({ options: issued.options, origin: ORIGIN });
    await verifyPasskeyLogin(d, { challengeId: issued.challengeId, response });

    await expect(
      verifyPasskeyLogin(d, { challengeId: issued.challengeId, response }),
    ).rejects.toMatchObject({ code: "passkey_challenge_invalid" });
  });

  it("rejects an expired challenge", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    await registerPasskey(authenticator, { id: userId, email: EMAIL });

    const d = deps();
    const issued = await issueLogin();
    const response = await authenticator.authenticate({ options: issued.options, origin: ORIGIN });
    clock = new Date(clock.getTime() + 5 * 60 * 1000 + 1);
    await expect(
      verifyPasskeyLogin(d, { challengeId: issued.challengeId, response }),
    ).rejects.toMatchObject({ code: "passkey_challenge_expired" });
  });

  it("rejects a challenge issued for another user", async () => {
    const ownerId = await insertUser(EMAIL);
    const otherId = await insertUser("other@example.com");
    const authenticator = new SoftwareAuthenticator();
    const d = deps();
    const issued = await scoped((scopedDb) =>
      createRegistrationOptions(d, scopedDb, {
        userId: ownerId,
        email: EMAIL,
        purpose: "register",
        credentials: [],
      }),
    );
    const response = await authenticator.register({ options: issued.options, origin: ORIGIN });
    await expect(
      scoped((scopedDb) =>
        verifyPasskeyRegistration(d, scopedDb, {
          userId: otherId,
          challengeId: issued.challengeId,
          response,
        }),
      ),
    ).rejects.toMatchObject({ code: "passkey_challenge_invalid" });
  });

  it("rejects a response from another origin", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    const d = deps();
    const issued = await scoped((scopedDb) =>
      createRegistrationOptions(d, scopedDb, {
        userId,
        email: EMAIL,
        purpose: "register",
        credentials: [],
      }),
    );
    const response = await authenticator.register({
      options: issued.options,
      origin: ORIGIN,
      originOverride: "https://evil.example.com",
    });
    await expect(
      scoped((scopedDb) =>
        verifyPasskeyRegistration(d, scopedDb, {
          userId,
          challengeId: issued.challengeId,
          response,
        }),
      ),
    ).rejects.toMatchObject({ code: "passkey_verification_failed" });
  });

  it("rejects a response signed for another RP ID", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    const d = deps();
    const issued = await scoped((scopedDb) =>
      createRegistrationOptions(d, scopedDb, {
        userId,
        email: EMAIL,
        purpose: "register",
        credentials: [],
      }),
    );
    const response = await authenticator.register({
      options: issued.options,
      origin: ORIGIN,
      rpId: "evil.example.com",
    });
    await expect(
      scoped((scopedDb) =>
        verifyPasskeyRegistration(d, scopedDb, {
          userId,
          challengeId: issued.challengeId,
          response,
        }),
      ),
    ).rejects.toMatchObject({ code: "passkey_verification_failed" });
  });

  it("rejects an assertion for an unknown credential", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    await registerPasskey(authenticator, { id: userId, email: EMAIL });

    const d = deps();
    const issued = await issueLogin();
    const response = await authenticator.authenticate({ options: issued.options, origin: ORIGIN });
    const unknown = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    await expect(
      verifyPasskeyLogin(d, {
        challengeId: issued.challengeId,
        response: { ...response, id: unknown, rawId: unknown },
      }),
    ).rejects.toMatchObject({ code: "passkey_credential_unknown" });
  });

  it("stores every counter advance and rejects a stale one", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    await registerPasskey(authenticator, { id: userId, email: EMAIL });

    await loginWith(authenticator);
    const second = await loginWith(authenticator);
    expect(second.result.credential.counter).toBe(2);

    // A cloned authenticator that replays an older counter is the classic WebAuthn signal.
    const d = deps();
    const issued = await issueLogin();
    const response = await authenticator.authenticate({ options: issued.options, origin: ORIGIN });
    await db.db
      .update(authPasskeys)
      .set({ counter: 100 })
      .where(eq(authPasskeys.id, second.result.credential.id));
    await expect(
      verifyPasskeyLogin(d, { challengeId: issued.challengeId, response }),
    ).rejects.toMatchObject({ code: "passkey_verification_failed" });
  });

  it("accepts an additional origin from auth.passkeys.origins", async () => {
    const userId = await insertUser(EMAIL);
    const extra = "http://localhost:5173";
    const d = deps({
      config: {
        enabled: true,
        rpName: "Facilis test",
        rpId: undefined,
        origins: [extra],
        enforcement: "off",
      },
    });
    const issued = await scoped((scopedDb) =>
      createRegistrationOptions(d, scopedDb, {
        userId,
        email: EMAIL,
        purpose: "register",
        credentials: [],
      }),
    );
    const authenticator = new SoftwareAuthenticator();
    const response = await authenticator.register({ options: issued.options, origin: extra });
    const credential = await scoped((scopedDb) =>
      verifyPasskeyRegistration(d, scopedDb, {
        userId,
        challengeId: issued.challengeId,
        response,
      }),
    );
    expect(credential.userId).toBe(userId);
  });

  it("refuses a relying party that is not the origin host or a parent domain", async () => {
    const d = deps({
      config: {
        enabled: true,
        rpName: "Facilis test",
        rpId: "other.example.com",
        origins: [],
        enforcement: "off",
      },
    });
    await expect(
      scoped((scopedDb) =>
        createRegistrationOptions(d, scopedDb, {
          userId: "11111111-1111-1111-1111-111111111111",
          email: EMAIL,
          purpose: "register",
          credentials: [],
        }),
      ),
    ).rejects.toMatchObject({ code: "passkey_misconfigured" });
  });
});

describe("recovery codes", () => {
  it("registers a replacement passkey and turns passkey-only off, consuming the code once", async () => {
    const userId = await insertUser(EMAIL, { password: "secret-1" });
    const original = new SoftwareAuthenticator();
    await registerPasskey(original, { id: userId, email: EMAIL });

    const activated = await activate(userId, "secret-1");
    expect(activated.recoveryCodes).toHaveLength(10);
    for (const code of activated.recoveryCodes) expect(code).toMatch(CODE_PATTERN);
    expect((await userState(userId))?.passkeyOnly).toBe(true);

    // The stored ids are hashes, never the plaintext codes.
    const stored = await db.db
      .select({ id: authPasskeyRecoveryCodes.id })
      .from(authPasskeyRecoveryCodes)
      .where(eq(authPasskeyRecoveryCodes.userId, userId));
    expect(stored).toHaveLength(10);
    for (const row of stored) expect(row.id).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.map((row) => row.id)).toContain(
      await hashRecoveryCode(activated.recoveryCodes[0] ?? ""),
    );

    const d = deps();
    const issued = await startPasskeyRecovery(d, {
      email: EMAIL,
      recoveryCode: activated.recoveryCodes[0] ?? "",
    });
    const replacement = new SoftwareAuthenticator();
    const response = await replacement.register({ options: issued.options, origin: ORIGIN });
    const recovered = await verifyPasskeyRecovery(d, {
      challengeId: issued.challengeId,
      response,
      label: "Replacement",
    });

    expect(recovered.user.id).toBe(userId);
    expect(recovered.user.passkeyOnly).toBe(false);
    expect(recovered.credential.userId).toBe(userId);
    const credentials = await listPasskeyCredentials(db.db, userId);
    expect(credentials.map((credential) => credential.label)).toEqual(["Laptop", "Replacement"]);

    // Single use: the same code cannot start a second recovery.
    await expect(
      startPasskeyRecovery(d, { email: EMAIL, recoveryCode: activated.recoveryCodes[0] ?? "" }),
    ).rejects.toMatchObject({ code: "passkey_recovery_invalid" });

    // The recovered account logs in with the replacement passkey.
    const signedIn = await loginWith(replacement);
    expect(signedIn.result.user.id).toBe(userId);
  });

  it("answers the same code for an unknown address and a malformed code", async () => {
    const d = deps();
    await expect(
      startPasskeyRecovery(d, { email: "missing@example.com", recoveryCode: "abcde-abcde" }),
    ).rejects.toMatchObject({ code: "passkey_recovery_invalid" });
    await expect(
      startPasskeyRecovery(d, { email: EMAIL, recoveryCode: "not-a-code" }),
    ).rejects.toMatchObject({ code: "passkey_recovery_invalid" });
  });
});

describe("passkey-only switch", () => {
  it("requires at least one credential before the password can be dropped", async () => {
    const userId = await insertUser(EMAIL, { password: "secret-1" });
    await expect(activate(userId, "secret-1")).rejects.toMatchObject({ code: "passkey_required" });
  });

  it("requires the password when the account stores one, and rotates the code set", async () => {
    const userId = await insertUser(EMAIL, { password: "secret-1" });
    const authenticator = new SoftwareAuthenticator();
    await registerPasskey(authenticator, { id: userId, email: EMAIL });

    await expect(activate(userId, "wrong")).rejects.toMatchObject({ code: "invalid_password" });
    const first = await activate(userId, "secret-1");
    expect(first.recoveryCodes).toHaveLength(10);
    expect((await userState(userId))?.passkeyOnly).toBe(true);
    await expect(activate(userId, "secret-1")).rejects.toMatchObject({
      code: "passkey_only_enabled",
    });

    // A second activation rotates: the old set is gone, a fresh one is stored.
    await scoped((scopedDb) => disablePasskeyOnly(scopedDb, { userId, password: "secret-1" }));
    const second = await activate(userId, "secret-1");
    const stored = await db.db
      .select({ id: authPasskeyRecoveryCodes.id })
      .from(authPasskeyRecoveryCodes)
      .where(eq(authPasskeyRecoveryCodes.userId, userId));
    expect(stored).toHaveLength(10);
    expect(stored.map((row) => row.id)).not.toContain(
      await hashRecoveryCode(first.recoveryCodes[0] ?? ""),
    );
    expect(stored.map((row) => row.id)).toContain(
      await hashRecoveryCode(second.recoveryCodes[0] ?? ""),
    );
  });

  it("disables with the password when one exists", async () => {
    const userId = await insertUser(EMAIL, { password: "secret-1" });
    const authenticator = new SoftwareAuthenticator();
    await registerPasskey(authenticator, { id: userId, email: EMAIL });
    await activate(userId, "secret-1");

    await expect(disable(userId, { password: "wrong" })).rejects.toMatchObject({
      code: "invalid_password",
    });
    await disable(userId, { password: "secret-1" });
    expect((await userState(userId))?.passkeyOnly).toBe(false);
    await expect(disable(userId, { password: "secret-1" })).rejects.toMatchObject({
      code: "passkey_only_disabled",
    });
  });

  it("disables with a recovery code when the account has no password", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    await registerPasskey(authenticator, { id: userId, email: EMAIL });
    const activated = await activate(userId);
    expect((await userState(userId))?.passkeyOnly).toBe(true);

    await expect(disable(userId, { recoveryCode: "00000-00000" })).rejects.toMatchObject({
      code: "passkey_recovery_invalid",
    });
    await disable(userId, { recoveryCode: activated.recoveryCodes[0] ?? "" });
    expect((await userState(userId))?.passkeyOnly).toBe(false);
  });

  it("requires user verification at login once the passkey is the only credential", async () => {
    const userId = await insertUser(EMAIL);
    const authenticator = new SoftwareAuthenticator();
    await registerPasskey(authenticator, { id: userId, email: EMAIL });
    // A passwordless account may authenticate without UV while the password is available...
    const optional = await loginWith(authenticator);
    expect(optional.result.user.id).toBe(userId);

    const activated = await activate(userId);
    expect(activated.recoveryCodes).toHaveLength(10);
    // ...but not once passkey-only is on: the strict posture applies there (decision §7).
    const d = deps();
    const issued = await issueLogin();
    const response = await authenticator.authenticate({
      options: issued.options,
      origin: ORIGIN,
      userVerified: false,
    });
    await expect(
      verifyPasskeyLogin(d, { challengeId: issued.challengeId, response }),
    ).rejects.toMatchObject({ code: "passkey_verification_failed" });
  });

  it("exposes the password-login gate as a pure helper", () => {
    expect(passwordLoginAllowed({ passkeyOnly: false })).toBe(true);
    expect(passwordLoginAllowed({ passkeyOnly: true })).toBe(false);
    expect(
      passwordLoginAllowed({ passkeyOnly: false }, { enforcement: "off", credentialCount: 1 }),
    ).toBe(true);
    expect(
      passwordLoginAllowed({ passkeyOnly: false }, { enforcement: "enrolled", credentialCount: 0 }),
    ).toBe(true);
    expect(
      passwordLoginAllowed({ passkeyOnly: false }, { enforcement: "enrolled", credentialCount: 1 }),
    ).toBe(false);
    expect(
      passwordLoginAllowed({ passkeyOnly: false }, { enforcement: "all", credentialCount: 0 }),
    ).toBe(false);
    expect(
      passwordLoginAllowed({ passkeyOnly: true }, { enforcement: "off", credentialCount: 1 }),
    ).toBe(false);
  });

  it("counts the account's credentials", async () => {
    const userId = await insertUser(EMAIL);
    expect(await countPasskeyCredentials(db.db, userId)).toBe(0);
    await registerPasskey(new SoftwareAuthenticator(), { id: userId, email: EMAIL });
    expect(await countPasskeyCredentials(db.db, userId)).toBe(1);
  });
});

describe("credential management", () => {
  it("lists, renames and deletes credentials, refusing to delete the last one", async () => {
    const userId = await insertUser(EMAIL);
    const first = new SoftwareAuthenticator();
    const second = new SoftwareAuthenticator();
    const firstRow = await registerPasskey(first, { id: userId, email: EMAIL }, "First");
    const secondRow = await registerPasskey(second, { id: userId, email: EMAIL }, "Second");

    const listed = await listPasskeyCredentials(db.db, userId);
    expect(listed.map((credential) => credential.label)).toEqual(["First", "Second"]);

    const renamed = await scoped((scopedDb) =>
      renamePasskeyCredential(scopedDb, userId, firstRow.credential.id, "  Primary  "),
    );
    expect(renamed?.label).toBe("Primary");
    expect(
      await scoped((scopedDb) =>
        renamePasskeyCredential(scopedDb, userId, secondRow.credential.id, " "),
      ),
    ).toMatchObject({ label: null });
    expect(
      await scoped((scopedDb) =>
        renamePasskeyCredential(scopedDb, userId, "11111111-1111-1111-1111-111111111111", "Nope"),
      ),
    ).toBeNull();

    expect(
      await scoped((scopedDb) =>
        deletePasskeyCredential(scopedDb, userId, "11111111-1111-1111-1111-111111111111"),
      ),
    ).toBe(false);
    expect(
      await scoped((scopedDb) =>
        deletePasskeyCredential(scopedDb, userId, secondRow.credential.id),
      ),
    ).toBe(true);
    await expect(
      scoped((scopedDb) => deletePasskeyCredential(scopedDb, userId, firstRow.credential.id)),
    ).rejects.toMatchObject({ code: "passkey_last_credential" });
    expect(await listPasskeyCredentials(db.db, userId)).toHaveLength(1);
  });
});

describe("SSO refusal", () => {
  const claims = {
    provider: "corp",
    subject: "subject-1",
    email: "sso@example.com",
    emailVerified: true,
  };
  const provider = { id: "corp", autoProvision: true };

  it("refuses a passkey-only account when the feature is enabled", async () => {
    await insertUser("sso@example.com", { passkeyOnly: true });
    await expect(
      resolveIdentity(system, claims, provider, {
        defaultRole: "user",
        claimUnverifiedPasswordAccount: false,
        passkeysEnabled: true,
        audit: noSsoAudit,
      }),
    ).rejects.toBeInstanceOf(SsoError);
    await expect(
      resolveIdentity(system, claims, provider, {
        defaultRole: "user",
        claimUnverifiedPasswordAccount: false,
        passkeysEnabled: true,
        audit: noSsoAudit,
      }),
    ).rejects.toMatchObject({ code: "sso_passkey_required" });
  });

  it("keeps the SSO login when the feature is disabled", async () => {
    const userId = await insertUser("sso@example.com", { passkeyOnly: true });
    const resolution = await resolveIdentity(system, claims, provider, {
      defaultRole: "user",
      claimUnverifiedPasswordAccount: false,
      passkeysEnabled: false,
      audit: noSsoAudit,
    });
    expect(resolution.userId).toBe(userId);
  });

  it("refuses an account with a credential when enforcement is enrolled", async () => {
    const userId = await insertUser("sso@example.com");
    await registerPasskey(new SoftwareAuthenticator(), { id: userId, email: "sso@example.com" });
    await expect(
      resolveIdentity(system, claims, provider, {
        defaultRole: "user",
        claimUnverifiedPasswordAccount: false,
        passkeysEnabled: true,
        passkeyEnforcement: "enrolled",
        audit: noSsoAudit,
      }),
    ).rejects.toMatchObject({ code: "sso_passkey_required" });
  });

  it("refuses every account when enforcement is all", async () => {
    await insertUser("sso@example.com");
    await expect(
      resolveIdentity(system, claims, provider, {
        defaultRole: "user",
        claimUnverifiedPasswordAccount: false,
        passkeysEnabled: true,
        passkeyEnforcement: "all",
        audit: noSsoAudit,
      }),
    ).rejects.toMatchObject({ code: "sso_passkey_required" });
  });
});
describe("email recovery links", () => {
  it("issues a single-use link that registers a replacement passkey", async () => {
    const userId = await insertUser(EMAIL);
    const d = deps();
    const issued = await issueRecoveryEmailToken(d, EMAIL);
    expect(issued).toMatchObject({ userId, email: EMAIL });
    if (issued === null) throw new Error("token was not issued");
    expect(issued.expiresAt.getTime()).toBe(clock.getTime() + PASSKEY_RECOVERY_EMAIL_TTL_MS);

    const options = await startEmailPasskeyRecovery(d, issued.token);
    const authenticator = new SoftwareAuthenticator();
    const response = await authenticator.register({ options: options.options, origin: ORIGIN });
    const recovered = await verifyPasskeyRecovery(d, {
      challengeId: options.challengeId,
      response,
    });
    expect(recovered.user.id).toBe(userId);
    expect(await countPasskeyCredentials(db.db, userId)).toBe(1);

    // The link is burned when the registration options are issued, like a recovery code.
    await expect(startEmailPasskeyRecovery(d, issued.token)).rejects.toMatchObject({
      code: "passkey_recovery_invalid",
    });
  });

  it("rotates earlier links when a new one is issued", async () => {
    const d = deps();
    await insertUser(EMAIL);
    const first = await issueRecoveryEmailToken(d, EMAIL);
    const second = await issueRecoveryEmailToken(d, EMAIL);
    if (first === null || second === null) throw new Error("tokens were not issued");
    await expect(startEmailPasskeyRecovery(d, first.token)).rejects.toMatchObject({
      code: "passkey_recovery_invalid",
    });
    await expect(startEmailPasskeyRecovery(d, second.token)).resolves.toMatchObject({
      challengeId: expect.any(String),
    });
  });

  it("answers null for an unknown account and refuses an expired link", async () => {
    const d = deps();
    expect(await issueRecoveryEmailToken(d, "ghost@example.com")).toBeNull();

    await insertUser(EMAIL);
    const issued = await issueRecoveryEmailToken(d, EMAIL);
    if (issued === null) throw new Error("token was not issued");
    clock = new Date(clock.getTime() + PASSKEY_RECOVERY_EMAIL_TTL_MS + 1);
    await expect(startEmailPasskeyRecovery(d, issued.token)).rejects.toMatchObject({
      code: "passkey_recovery_invalid",
    });
  });
});
