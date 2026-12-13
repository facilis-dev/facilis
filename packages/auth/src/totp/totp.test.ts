import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { runWithPolicyScope, type FacilisDb, type PolicyScopedDatabase } from "@facilis.dev/db";

import {
  createAuthenticationOptions,
  createRegistrationOptions,
  loadPasskeyDescriptors,
  verifyPasskeyLogin,
  verifyPasskeyRegistration,
  type PasskeyDeps,
} from "../passkeys/index.ts";
import { SoftwareAuthenticator } from "../passkeys/test-support.ts";
import { hashPassword } from "../password.ts";
import { users } from "../tables.ts";
import { createAuthTestDb } from "../test-support.ts";
import {
  authTotpChallenges,
  authTotpRecoveryCodes,
  beginTotpChallenge,
  confirmTotpEnrollment,
  disableTotp,
  hasConfirmedTotp,
  loadTotpCredential,
  recoverWithRecoveryCode,
  startTotpEnrollment,
  totpCode,
  totpCounter,
  totpLoginGate,
  totpStatus,
  verifyTotpLogin,
  type TotpConfigLike,
  type TotpDeps,
} from "./index.ts";

/**
 * Enrollment, login challenge, recovery and disabling
 * (D-20261211-totp-is-the-second-factor-for-password-logins).
 *
 * Every step runs through the same scoped/system seams the routes use, so the tests prove the
 * RLS boundary and the challenge lifecycle, not only the arithmetic (primitives.test.ts).
 */

const TENANT_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const OTHER_TENANT_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const EMAIL = "user@example.com";
const ORIGIN = "https://app.example.com";

let db: FacilisDb;
let system: TotpDeps["system"];
let clock: Date;
/** One signed-in identity per tenant: the tightened users policy needs a non-empty app.user_id. */
let actorInTenant: string;
let actorInOtherTenant: string;

function config(overrides: Partial<TotpConfigLike> = {}): TotpConfigLike {
  return { enabled: true, enforcement: "off", ...overrides };
}

function deps(overrides: Partial<TotpDeps> = {}): TotpDeps {
  return { config: config(), db: db.db, system, now: () => clock, ...overrides };
}

function scoped<T>(
  fn: (scopedDb: PolicyScopedDatabase) => Promise<T>,
  tenantId = TENANT_ID,
): Promise<T> {
  return runWithPolicyScope(
    db,
    { tenantId, userId: tenantId === OTHER_TENANT_ID ? actorInOtherTenant : actorInTenant },
    fn,
  );
}

async function insertUser(
  email: string,
  options: {
    readonly password?: string;
    readonly passkeyOnly?: boolean;
    readonly tenantId?: string;
  } = {},
): Promise<string> {
  const [row] = await db.db
    .insert(users)
    .values({
      email,
      tenantId: options.tenantId ?? TENANT_ID,
      passwordHash: options.password === undefined ? null : await hashPassword(options.password),
      passkeyOnly: options.passkeyOnly ?? false,
    })
    .returning({ id: users.id });
  if (row === undefined) throw new Error("failed to insert user fixture");
  return row.id;
}

/** Runs the enrollment a user performs while signed in: start, then confirm with one code. */
async function enroll(userId: string) {
  const d = deps();
  const started = await scoped((scopedDb) => startTotpEnrollment(d, scopedDb, userId));
  const code = await totpCode(started.secret, clock.getTime());
  const confirmed = await scoped((scopedDb) =>
    confirmTotpEnrollment(d, scopedDb, { userId, code }),
  );
  return { ...started, confirmed };
}

/** Confirmation claims its step, so a login begins at least one step later. */
async function loginCode(secret: string, advanceSteps = 1): Promise<string> {
  clock = new Date(clock.getTime() + advanceSteps * 30_000);
  return totpCode(secret, clock.getTime());
}

/** A password login that reached the TOTP gate: the same calls the login route makes. */
async function passwordLogin(userId: string): Promise<{
  readonly gate: ReturnType<typeof totpLoginGate>;
  readonly challengeId?: string;
}> {
  const d = deps();
  const confirmed = await hasConfirmedTotp(db.db, userId);
  const gate = totpLoginGate(d.config, confirmed);
  if (gate.action !== "challenge") return { gate };
  return { gate, challengeId: await beginTotpChallenge(d, userId) };
}

/** The passkey protocol needs its own dependency slice (relying party), not the TOTP one. */
function passkeyDeps(): PasskeyDeps {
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
  };
}

beforeAll(async () => {
  db = await createAuthTestDb();
  system = (_options, fn) =>
    runWithPolicyScope(db, { tenantId: TENANT_ID, userId: actorInTenant }, fn);
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  clock = new Date("2026-12-11T12:00:00.000Z");
  await db.db.delete(users);
  // The fixtures the scoped transactions act as. The policy only needs an identity in the
  // tenant; the real flow's identity is the request user (enrollment) or the system account.
  const actors = await db.db
    .insert(users)
    .values([
      { email: "system@facilis.invalid", tenantId: TENANT_ID, isService: true },
      { email: "system+other@facilis.invalid", tenantId: OTHER_TENANT_ID, isService: true },
    ])
    .returning({ id: users.id, tenantId: users.tenantId });
  const own = actors.find((row) => row.tenantId === TENANT_ID);
  const other = actors.find((row) => row.tenantId === OTHER_TENANT_ID);
  if (own === undefined || other === undefined) throw new Error("failed to insert actor fixtures");
  actorInTenant = own.id;
  actorInOtherTenant = other.id;
});

describe("enrollment", () => {
  it("starts with a fresh secret and an otpauth URI for the account email", async () => {
    const userId = await insertUser(EMAIL);
    const started = await scoped((scopedDb) => startTotpEnrollment(deps(), scopedDb, userId));

    expect(started.secret).toMatch(/^[A-Z2-7]+$/);
    const uri = new URL(started.otpauthUri);
    expect(uri.searchParams.get("secret")).toBe(started.secret);
    expect(uri.pathname).toContain(encodeURIComponent(EMAIL));
    expect(uri.searchParams.get("issuer")).toBe("Facilis");

    const status = await totpStatus(db.db, userId);
    expect(status).toEqual({ enabled: false, confirmedAt: null });
  });

  it("confirms with one code, sets confirmed_at and returns ten recovery codes once", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);

    expect(enrolled.confirmed.recoveryCodes).toHaveLength(10);
    const status = await totpStatus(db.db, userId);
    expect(status.enabled).toBe(true);
    expect(status.confirmedAt).toEqual(clock);

    const stored = await db.db
      .select({ codeHash: authTotpRecoveryCodes.codeHash })
      .from(authTotpRecoveryCodes)
      .where(eq(authTotpRecoveryCodes.userId, userId));
    expect(stored).toHaveLength(10);
    // Only hashes are stored: no plaintext code survives the response.
    const plaintext = new Set(enrolled.confirmed.recoveryCodes);
    for (const row of stored) expect(plaintext.has(row.codeHash)).toBe(false);
    for (const row of stored) expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("claims the confirmation step so that code cannot be replayed as a login", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);
    expect((await loadTotpCredential(db.db, userId))?.lastUsedStep).toBe(
      totpCounter(clock.getTime()),
    );

    const login = await passwordLogin(userId);
    const sameCode = await totpCode(enrolled.secret, clock.getTime());
    await expect(
      verifyTotpLogin(deps(), { challengeId: login.challengeId ?? null, code: sameCode }),
    ).rejects.toMatchObject({ code: "totp_verification_failed" });

    // The rejected attempt did not consume the challenge: the next step finishes the login.
    const nextCode = await loginCode(enrolled.secret);
    await expect(
      verifyTotpLogin(deps(), { challengeId: login.challengeId ?? null, code: nextCode }),
    ).resolves.toMatchObject({ user: { id: userId } });
  });

  it("refuses a wrong confirmation code and leaves the credential unconfirmed", async () => {
    const userId = await insertUser(EMAIL);
    const d = deps();
    await scoped((scopedDb) => startTotpEnrollment(d, scopedDb, userId));
    await expect(
      scoped((scopedDb) => confirmTotpEnrollment(d, scopedDb, { userId, code: "000000" })),
    ).rejects.toMatchObject({ code: "totp_verification_failed" });
    expect(await hasConfirmedTotp(db.db, userId)).toBe(false);
  });

  it("replaces an unconfirmed secret but refuses to replace a confirmed one", async () => {
    const userId = await insertUser(EMAIL);
    const d = deps();
    const first = await scoped((scopedDb) => startTotpEnrollment(d, scopedDb, userId));
    const second = await scoped((scopedDb) => startTotpEnrollment(d, scopedDb, userId));
    expect(second.secret).not.toBe(first.secret);

    const code = await totpCode(second.secret, clock.getTime());
    await scoped((scopedDb) => confirmTotpEnrollment(d, scopedDb, { userId, code }));
    await expect(
      scoped((scopedDb) => startTotpEnrollment(d, scopedDb, userId)),
    ).rejects.toMatchObject({ code: "totp_already_enrolled" });
  });

  it("refuses to confirm when nothing is pending", async () => {
    const userId = await insertUser(EMAIL);
    await expect(
      scoped((scopedDb) => confirmTotpEnrollment(deps(), scopedDb, { userId, code: "123456" })),
    ).rejects.toMatchObject({ code: "totp_not_enrolled" });
  });
});

describe("password-login gate", () => {
  it("passes straight to a session when the feature is off or the account never enrolled", async () => {
    const userId = await insertUser(EMAIL);
    expect(totpLoginGate(config({ enabled: false }), true)).toEqual({ action: "session" });
    expect(totpLoginGate(config(), false)).toEqual({ action: "session" });
    const login = await passwordLogin(userId);
    expect(login.gate).toEqual({ action: "session" });
  });

  it("challenges a confirmed account with an HttpOnly-cookie challenge", async () => {
    const userId = await insertUser(EMAIL);
    await enroll(userId);
    const login = await passwordLogin(userId);
    expect(login.gate).toEqual({ action: "challenge" });
    expect(login.challengeId).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const rows = await db.db
      .select({ id: authTotpChallenges.id })
      .from(authTotpChallenges)
      .where(eq(authTotpChallenges.userId, userId));
    expect(rows).toHaveLength(1);
    // The row key is sha256(random); the cookie value itself is never stored.
    expect(rows[0]?.id).not.toBe(login.challengeId);
  });
});

describe("challenge verification", () => {
  it("verifies a current code, consumes the challenge and rejects a replay", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);
    const login = await passwordLogin(userId);
    const code = await loginCode(enrolled.secret);

    const verified = await verifyTotpLogin(deps(), {
      challengeId: login.challengeId ?? null,
      code,
    });
    expect(verified.user.id).toBe(userId);

    await expect(
      verifyTotpLogin(deps(), { challengeId: login.challengeId ?? null, code }),
    ).rejects.toMatchObject({ code: "totp_challenge_invalid" });
  });

  it("accepts the neighbouring step and rejects a wrong code without burning the challenge", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);
    const login = await passwordLogin(userId);
    const code = await loginCode(enrolled.secret);

    await expect(
      verifyTotpLogin(deps(), { challengeId: login.challengeId ?? null, code: "000000" }),
    ).rejects.toMatchObject({ code: "totp_verification_failed" });

    // The typo did not consume the step: the correct code still finishes this login.
    const verified = await verifyTotpLogin(deps(), {
      challengeId: login.challengeId ?? null,
      code,
    });
    expect(verified.user.id).toBe(userId);
  });

  it("rejects the same code replayed on a fresh challenge", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);
    const code = await loginCode(enrolled.secret);

    const first = await passwordLogin(userId);
    await expect(
      verifyTotpLogin(deps(), { challengeId: first.challengeId ?? null, code }),
    ).resolves.toMatchObject({ user: { id: userId } });

    // A new password login mints a new challenge, but the observed code is spent: the step is
    // recorded on the credential, so the replay is indistinguishable from a wrong code.
    const second = await passwordLogin(userId);
    expect(second.challengeId).not.toBe(first.challengeId);
    await expect(
      verifyTotpLogin(deps(), { challengeId: second.challengeId ?? null, code }),
    ).rejects.toMatchObject({ code: "totp_verification_failed" });
  });

  it("accepts a later step and rejects one at or before the claimed step", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);
    const code = await loginCode(enrolled.secret, 2);

    const first = await passwordLogin(userId);
    await expect(
      verifyTotpLogin(deps(), { challengeId: first.challengeId ?? null, code }),
    ).resolves.toMatchObject({ user: { id: userId } });

    // The step before the claimed one is still inside the +/-1 window but already spent.
    const earlier = await totpCode(enrolled.secret, clock.getTime() - 30_000);
    const second = await passwordLogin(userId);
    await expect(
      verifyTotpLogin(deps(), { challengeId: second.challengeId ?? null, code: earlier }),
    ).rejects.toMatchObject({ code: "totp_verification_failed" });

    const later = await loginCode(enrolled.secret);
    await expect(
      verifyTotpLogin(deps(), { challengeId: second.challengeId ?? null, code: later }),
    ).resolves.toMatchObject({ user: { id: userId } });
  });

  it("rejects an expired challenge and a missing cookie", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);
    const login = await passwordLogin(userId);
    const code = await totpCode(enrolled.secret, clock.getTime() + 6 * 60 * 1000);
    clock = new Date(clock.getTime() + 5 * 60 * 1000 + 1);
    await expect(
      verifyTotpLogin(deps(), { challengeId: login.challengeId ?? null, code }),
    ).rejects.toMatchObject({ code: "totp_challenge_expired" });
    await expect(verifyTotpLogin(deps(), { challengeId: null, code })).rejects.toMatchObject({
      code: "totp_challenge_invalid",
    });
  });

  it("refuses a challenge whose credential was disabled in the meantime", async () => {
    const userId = await insertUser(EMAIL, { password: "correct horse" });
    const enrolled = await enroll(userId);
    const login = await passwordLogin(userId);
    await scoped((scopedDb) => disableTotp(scopedDb, { userId, password: "correct horse" }));
    const code = await totpCode(enrolled.secret, clock.getTime());
    await expect(
      verifyTotpLogin(deps(), { challengeId: login.challengeId ?? null, code }),
    ).rejects.toMatchObject({ code: "totp_not_enrolled" });
  });
});

describe("recovery codes", () => {
  it("consumes a code exactly once and leaves the others usable", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);
    const [first = "", second = ""] = enrolled.confirmed.recoveryCodes;

    const login = await passwordLogin(userId);
    const recovered = await recoverWithRecoveryCode(deps(), {
      challengeId: login.challengeId ?? null,
      code: first.toLowerCase().replace(/-/g, " "),
    });
    expect(recovered.user.id).toBe(userId);

    const reused = await passwordLogin(userId);
    await expect(
      recoverWithRecoveryCode(deps(), { challengeId: reused.challengeId ?? null, code: first }),
    ).rejects.toMatchObject({ code: "totp_recovery_invalid" });

    const other = await passwordLogin(userId);
    await expect(
      recoverWithRecoveryCode(deps(), { challengeId: other.challengeId ?? null, code: second }),
    ).resolves.toMatchObject({ user: { id: userId } });

    const used = await db.db
      .select({ id: authTotpRecoveryCodes.id })
      .from(authTotpRecoveryCodes)
      .where(and(eq(authTotpRecoveryCodes.userId, userId), isNull(authTotpRecoveryCodes.usedAt)));
    expect(used).toHaveLength(8);
  });

  it("rejects an unknown code without consuming the challenge", async () => {
    const userId = await insertUser(EMAIL);
    const enrolled = await enroll(userId);
    const login = await passwordLogin(userId);
    await expect(
      recoverWithRecoveryCode(deps(), {
        challengeId: login.challengeId ?? null,
        code: "AAAA-BBBB",
      }),
    ).rejects.toMatchObject({ code: "totp_recovery_invalid" });
    const [code = ""] = enrolled.confirmed.recoveryCodes;
    await expect(
      recoverWithRecoveryCode(deps(), { challengeId: login.challengeId ?? null, code }),
    ).resolves.toMatchObject({ user: { id: userId } });
  });
});

describe("disabling", () => {
  it("requires the current password and deletes the credential with its codes", async () => {
    const userId = await insertUser(EMAIL, { password: "correct horse" });
    await enroll(userId);
    await expect(
      scoped((scopedDb) => disableTotp(scopedDb, { userId, password: "wrong" })),
    ).rejects.toMatchObject({ code: "invalid_password" });
    expect(await totpStatus(db.db, userId)).toMatchObject({ enabled: true });

    await scoped((scopedDb) => disableTotp(scopedDb, { userId, password: "correct horse" }));
    expect(await loadTotpCredential(db.db, userId)).toBeNull();
    const codes = await db.db
      .select({ id: authTotpRecoveryCodes.id })
      .from(authTotpRecoveryCodes)
      .where(eq(authTotpRecoveryCodes.userId, userId));
    expect(codes).toHaveLength(0);
    expect(await totpStatus(db.db, userId)).toEqual({ enabled: false, confirmedAt: null });
  });

  it("refuses a passkey-only account and one without a password", async () => {
    const passkeyOnly = await insertUser("passkey@example.com", {
      password: "correct horse",
      passkeyOnly: true,
    });
    await enroll(passkeyOnly);
    await expect(
      scoped((scopedDb) =>
        disableTotp(scopedDb, { userId: passkeyOnly, password: "correct horse" }),
      ),
    ).rejects.toMatchObject({ code: "totp_passkey_only" });

    const noPassword = await insertUser("nopassword@example.com");
    await enroll(noPassword);
    await expect(
      scoped((scopedDb) => disableTotp(scopedDb, { userId: noPassword, password: "x" })),
    ).rejects.toMatchObject({ code: "totp_password_not_set" });
  });
});

describe("required policy", () => {
  it("refuses a password login for an account without a credential", async () => {
    const userId = await insertUser(EMAIL);
    const login = await passwordLogin(userId);
    expect(login.gate).toEqual({ action: "session" });
    const required = config({ enforcement: "required" });
    const confirmed = await hasConfirmedTotp(db.db, userId);
    expect(totpLoginGate(required, confirmed)).toEqual({ action: "enrollment_required" });
    expect(totpLoginGate(required, true)).toEqual({ action: "challenge" });
  });
});

describe("tenant isolation (RLS)", () => {
  it("hides a credential and a challenge from another tenant scope", async () => {
    const userId = await insertUser(EMAIL);
    await enroll(userId);
    const login = await passwordLogin(userId);

    const outside = await scoped(
      async (scopedDb) => ({
        credential: await loadTotpCredential(scopedDb, userId),
        status: await totpStatus(scopedDb, userId),
      }),
      OTHER_TENANT_ID,
    );
    expect(outside.status).toEqual({ enabled: false, confirmedAt: null });
    expect(outside.credential).toBeNull();

    await expect(
      scoped((scopedDb) => dbChallengeCount(scopedDb, userId), OTHER_TENANT_ID),
    ).resolves.toBe(0);
    expect(login.challengeId).toBeDefined();
  });
});

async function dbChallengeCount(scopedDb: PolicyScopedDatabase, userId: string): Promise<number> {
  const rows = await scopedDb
    .select({ id: authTotpChallenges.id })
    .from(authTotpChallenges)
    .where(eq(authTotpChallenges.userId, userId));
  return rows.length;
}

describe("passkey logins are unaffected", () => {
  it("signs in with a passkey and creates no TOTP challenge", async () => {
    const userId = await insertUser(EMAIL);
    await enroll(userId);
    const authenticator = new SoftwareAuthenticator();
    const passkeys = passkeyDeps();

    const registration = await scoped((scopedDb) =>
      createRegistrationOptions(passkeys, scopedDb, {
        userId,
        email: EMAIL,
        purpose: "register",
        credentials: [],
      }),
    );
    const registrationResponse = await authenticator.register({
      options: registration.options,
      origin: ORIGIN,
    });
    await scoped((scopedDb) =>
      verifyPasskeyRegistration(passkeys, scopedDb, {
        userId,
        challengeId: registration.challengeId,
        response: registrationResponse,
      }),
    );
    expect(await loadPasskeyDescriptors(db.db, userId)).toHaveLength(1);

    // The passkey login path never consults the TOTP gate: it verifies the assertion and
    // returns the user directly, leaving the TOTP challenge table empty
    // (D-20261211: a passkey login is already two factors).
    const issued = await scoped((scopedDb) => createAuthenticationOptions(passkeys, scopedDb));
    const response = await authenticator.authenticate({ options: issued.options, origin: ORIGIN });
    const login = await verifyPasskeyLogin(passkeys, {
      challengeId: issued.challengeId,
      response,
    });
    expect(login.user.id).toBe(userId);
    const challenges = await db.db
      .select({ id: authTotpChallenges.id })
      .from(authTotpChallenges)
      .where(eq(authTotpChallenges.userId, userId));
    expect(challenges).toHaveLength(0);
  });
});
