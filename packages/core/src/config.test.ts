import { describe, expect, it } from "vitest";

import {
  DEFAULT_LOGGING_CONFIG,
  DEFAULT_STORAGE_CONFIG,
  defineConfig,
  facilisConfigSchema,
  type FacilisConfig,
  type FacilisConfigInput,
} from "./config.ts";

const SPEC_AUTH = {
  permissions: ["todos:read", "todos:write", "users:read", "users:manage", "admin:*"],
  roles: {
    admin: ["*"],
    manager: ["todos:read", "todos:write", "users:read"],
    user: ["todos:read", "todos:write"],
    viewer: ["todos:read"],
  },
  defaultRole: "user",
  sessionDurationMs: 1000 * 60 * 60 * 24 * 7,
  sso: {
    providers: [],
    failureRedirect: "/login",
    stateTtlMs: 10 * 60 * 1000,
  },
  verification: {
    enabled: false,
    tokenTtlMs: 1000 * 60 * 60 * 24,
    successRedirect: "/login",
    failureRedirect: "/login",
  },
} as const;

const FULL_CONFIG: FacilisConfig = {
  release: { ref: "main" },
  db: {
    tenantColumns: ["tenantId"],
    ownerColumns: ["ownerId"],
  },
  i18n: { defaultLocale: "en", locales: ["en", "fr"] },
  egress: { enabled: false, targets: [] },
  client: { capabilities: [] },
  auth: {
    ...SPEC_AUTH,
    apiClients: {
      enabled: false,
      tokenTtlMs: 3_600_000,
      rateLimit: { windowMs: 60_000, maxRequests: 30 },
    },
    passkeys: {
      enabled: false,
      rpName: "Facilis app",
      rpId: undefined,
      origins: [],
      enforcement: "off",
      emailRecovery: false,
    },
    totp: { enabled: false, enforcement: "off" },
    serviceAccounts: { system: "system@facilis.invalid", jobs: "jobs@facilis.invalid" },
  },
  jobs: {
    maxConcurrent: 3,
    maxAttempts: 2,
    retryDelayMs: 500,
    retryMaxDelayMs: 10_000,
    timeoutMs: 5000,
    pollIntervalMs: 500,
    persist: false,
    retentionDays: 7,
    retentionMaxRows: 50,
    retentionSweepMs: 60_000,
  },
  workflows: { tickIntervalMs: 750, persist: false, defaultTaskTtlMs: 60_000 },
  storage: {
    maxUploadBytes: 5 * 1024 * 1024,
    tokenTtlSeconds: 120,
    encryption: { enabled: true },
  },
  logging: DEFAULT_LOGGING_CONFIG,
  security: { trustedOrigins: ["https://app.example.com"] },
  nitro: { serverDir: "./backend" },
  prerender: { routes: ["/", "/about"], origin: "https://example.com" },
  runtime: {
    databaseMode: "pglite",
    storageDriver: "s3",
    logLevel: "debug",
    logTrustProxy: true,
    databaseUrl: { secret: true },
  },
  public: { appName: "Facilis" },
};

describe("removed config keys (D-224)", () => {
  it("names the runtime replacement and the variable instead of Zod's unrecognized key", () => {
    const legacy = {
      auth: SPEC_AUTH,
      logging: { level: "debug" },
    } as unknown as FacilisConfigInput;
    expect(() => defineConfig(legacy)).toThrow(
      /logging\.level has moved to runtime\.logLevel[\s\S]*FACILIS_LOG_LEVEL/,
    );
  });

  it("covers the whole moved set in one report", () => {
    const legacy = {
      auth: SPEC_AUTH,
      db: { mode: "postgres" },
      storage: { bucket: "files", forcePathStyle: true },
      logging: { trustProxy: true },
    } as unknown as FacilisConfigInput;
    expect(() => defineConfig(legacy)).toThrow(
      /db\.mode[\s\S]*logging\.trustProxy[\s\S]*storage\.bucket[\s\S]*storage\.forcePathStyle/,
    );
  });
});

describe("defineConfig", () => {
  it("accepts the SPEC §8.4.1 auth declaration on its own", () => {
    const config = defineConfig({ auth: SPEC_AUTH });

    expect(config.auth.roles.admin).toEqual(["*"]);
    expect(config.auth.defaultRole).toBe("user");
  });

  it("resolves the full config shape when sections are omitted", () => {
    const config = defineConfig({ auth: SPEC_AUTH });

    expect(config.release).toEqual({ ref: "main" });
    expect(config.db).toEqual({
      tenantColumns: ["tenantId"],
      ownerColumns: ["ownerId"],
    });
    expect(config.i18n).toEqual({ defaultLocale: "en", locales: ["en"] });
    expect(config.auth.sessionDurationMs).toBe(1000 * 60 * 60 * 24 * 7);
    // API clients are opt-in, tokens last one hour and issuance is throttled (V3a, D-143).
    expect(config.auth.apiClients).toEqual({
      enabled: false,
      tokenTtlMs: 3_600_000,
      rateLimit: { windowMs: 60_000, maxRequests: 30 },
    });
    // The queue is safe by default: two slots, no retry, persisted (D-107), and the queue
    // prunes itself after 30 days / 1000 rows per table (D-20261211).
    expect(config.jobs).toEqual({
      maxConcurrent: 2,
      maxAttempts: 1,
      retryDelayMs: 5000,
      retryMaxDelayMs: 300_000,
      timeoutMs: 30_000,
      pollIntervalMs: 1000,
      persist: true,
      retentionDays: 30,
      retentionMaxRows: 1000,
      retentionSweepMs: 3_600_000,
    });
    // Uploads are safe by default in dev: local driver, 10 MiB, five-minute tokens.
    expect(config.storage).toEqual(DEFAULT_STORAGE_CONFIG);
    // Same-origin only unless the project names another origin (SPEC §8).
    expect(config.security).toEqual({ trustedOrigins: [] });
    expect(config.nitro).toEqual({});
  });

  it("passes the project's Nitro options through untouched", () => {
    const nitro = {
      serverDir: "./backend",
      experimental: { openAPI: false },
      devServer: { runner: "self" },
    };

    // Any Nitro option is legal here: Facilis does not narrow or strip the section.
    const config = defineConfig({ auth: SPEC_AUTH, nitro });

    expect(config.nitro).toEqual(nitro);
  });

  it("rejects a Nitro section that is not an object", () => {
    expect(() => defineConfig({ auth: SPEC_AUTH, nitro: ["server"] as never })).toThrow(/nitro/);
  });

  it("returns an explicit full config unchanged", () => {
    const config = defineConfig(FULL_CONFIG);

    expect(config).toEqual(FULL_CONFIG);
  });

  it("accepts a wildcard role permission but not a wildcard permission declaration", () => {
    expect(() => defineConfig({ auth: SPEC_AUTH })).not.toThrow();

    expect(() =>
      defineConfig({
        auth: {
          ...SPEC_AUTH,
          permissions: [...SPEC_AUTH.permissions, "*"],
        },
      }),
    ).toThrow(/only valid inside auth\.roles/);
  });

  it("rejects a role that references an undeclared permission", () => {
    expect(() =>
      defineConfig({
        auth: {
          permissions: ["todos:read"],
          roles: { user: ["todos:read", "todos:delete"] },
          defaultRole: "user",
        },
      }),
    ).toThrow(/role "user" references unknown permission "todos:delete"/);
  });

  it("rejects a defaultRole that is not declared in roles", () => {
    expect(() =>
      defineConfig({
        auth: {
          permissions: ["todos:read"],
          roles: { viewer: ["todos:read"] },
          defaultRole: "user",
        },
      }),
    ).toThrow(/defaultRole "user" is not a key of auth\.roles/);
  });

  it("rejects duplicate permissions inside a role and in the permission list", () => {
    expect(() =>
      defineConfig({
        auth: {
          permissions: ["todos:read"],
          roles: { user: ["todos:read", "todos:read"] },
          defaultRole: "user",
        },
      }),
    ).toThrow(/repeats "todos:read"/);

    expect(() =>
      defineConfig({
        auth: {
          permissions: ["todos:read", "todos:read"],
          roles: { user: [] },
          defaultRole: "user",
        },
      }),
    ).toThrow(/duplicate permission "todos:read"/);
  });

  it("validates the jobs section and rejects an unknown key", () => {
    expect(() => defineConfig({ auth: SPEC_AUTH, jobs: { maxConcurrent: 0 } as never })).toThrow(
      /maxConcurrent/,
    );
    expect(() =>
      defineConfig({
        auth: SPEC_AUTH,
        jobs: { concurrency: 2 } as unknown as FacilisConfig["jobs"],
      }),
    ).toThrow(/Unrecognized key/);
  });

  it("accepts 0 as the off switch of each retention dimension", () => {
    // 0 is meaningful, not a missing value: it disables that dimension (both 0 = no sweep).
    const off = defineConfig({
      auth: SPEC_AUTH,
      jobs: { retentionDays: 0, retentionMaxRows: 0 },
    });
    expect(off.jobs.retentionDays).toBe(0);
    expect(off.jobs.retentionMaxRows).toBe(0);
    expect(off.jobs.retentionSweepMs).toBe(3_600_000);
  });

  it("rejects a negative retention window and a sub-second sweep", () => {
    expect(() => defineConfig({ auth: SPEC_AUTH, jobs: { retentionDays: -1 } })).toThrow(
      /retentionDays/,
    );
    expect(() => defineConfig({ auth: SPEC_AUTH, jobs: { retentionMaxRows: -5 } })).toThrow(
      /retentionMaxRows/,
    );
    // A sweep under a second would query three tables in a loop for no benefit.
    expect(() => defineConfig({ auth: SPEC_AUTH, jobs: { retentionSweepMs: 999 } })).toThrow(
      /retentionSweepMs/,
    );
  });

  it("parses the storage encryption switch and rejects unknown storage keys", () => {
    const config = defineConfig({ auth: SPEC_AUTH, storage: { encryption: { enabled: true } } });

    expect(config.storage.encryption).toEqual({ enabled: true });
    expect(() =>
      defineConfig({ auth: SPEC_AUTH, storage: { encryption: { algorithm: "aes" } } as never }),
    ).toThrow(/Unrecognized key/);
  });

  it("accepts exact http(s) trusted origins", () => {
    const config = defineConfig({
      auth: SPEC_AUTH,
      security: { trustedOrigins: ["https://app.example.com", "http://localhost:3000"] },
    });

    expect(config.security.trustedOrigins).toEqual([
      "https://app.example.com",
      "http://localhost:3000",
    ]);
  });

  it("rejects a trusted origin that is not an absolute http(s) origin", () => {
    for (const entry of [
      "example.com",
      "https://example.com/",
      "https://example.com/path",
      "https://example.com?q=1",
      "https://example.com#fragment",
      "ftp://example.com",
    ]) {
      expect(() =>
        defineConfig({ auth: SPEC_AUTH, security: { trustedOrigins: [entry] } }),
      ).toThrow(/security\.trustedOrigins/);
    }
  });

  it("rejects an unknown security key", () => {
    expect(() =>
      defineConfig({
        auth: SPEC_AUTH,
        security: { origins: ["https://example.com"] } as never,
      }),
    ).toThrow(/Unrecognized key/);
  });

  it("rejects the removed db.mode key with its runtime replacement", () => {
    expect(() =>
      defineConfig({ ...FULL_CONFIG, db: { ...FULL_CONFIG.db, mode: "pglite" } as never }),
    ).toThrow(/db\.mode has moved to runtime\.databaseMode/);
  });

  it("rejects a non-positive session duration", () => {
    expect(() => defineConfig({ auth: { ...SPEC_AUTH, sessionDurationMs: 0 } })).toThrow(
      /sessionDurationMs/,
    );
  });

  it("rejects a default locale that is not listed", () => {
    expect(() =>
      defineConfig({ ...FULL_CONFIG, i18n: { defaultLocale: "de", locales: ["en"] } }),
    ).toThrow(/defaultLocale "de" must be listed/);
  });

  it("rejects unknown top-level sections instead of silently dropping them", () => {
    expect(() =>
      defineConfig({ ...FULL_CONFIG, releaseRef: "main" } as unknown as FacilisConfig),
    ).toThrow(/Unrecognized key/);
  });

  it("reports every issue through the schema without throwing", () => {
    const result = facilisConfigSchema.safeParse({
      auth: {
        permissions: ["todos:read"],
        roles: { user: ["todos:delete"] },
        defaultRole: "admin",
      },
    });

    expect(result.success).toBe(false);
    if (result.success) return;
    const messages = result.error.issues.map((issue) => issue.message);
    expect(messages.some((message) => message.includes("unknown permission"))).toBe(true);
    expect(messages.some((message) => message.includes("defaultRole"))).toBe(true);
  });
});
