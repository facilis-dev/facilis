import { beforeEach, describe, expect, it, vi } from "vitest";

const resolveServiceAccounts = vi.hoisted(() => vi.fn());
const runWithPolicyScope = vi.hoisted(() => vi.fn());

vi.mock("#facilis/config", () => ({ projectRoot: "/tmp/facilis-db-bootstrap-test" }));
vi.mock("#facilis/db-views", () => ({ default: [] }));
vi.mock("@facilis.dev/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@facilis.dev/auth")>();
  return { ...actual, resolveServiceAccounts };
});
// The resolution runs inside a tenant-scoped transaction (production connects as facilis_app),
// so the boot step is what opens it: the fake hands the resolver a stand-in transaction.
vi.mock("@facilis.dev/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@facilis.dev/db")>();
  return { ...actual, runWithPolicyScope };
});

import { defineConfig, type FacilisConfig, type ManifestWarning } from "@facilis.dev/core";
import { ServiceAccountError, type ResolvedServiceAccounts } from "@facilis.dev/auth";
import type { FacilisDb, ServiceAccount } from "@facilis.dev/db";

import { resolveBootServiceAccounts } from "./db-bootstrap.ts";

const FAKE_DB = { driver: "pglite" } as unknown as FacilisDb;
const SCOPED_TX = { scoped: true };
const TENANT = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

const PROJECT_CONFIG: FacilisConfig = defineConfig({
  auth: { defaultRole: "user", roles: { admin: [], user: [] } },
});

const SYSTEM_ACCOUNT: ServiceAccount = {
  userId: "11111111-1111-1111-1111-111111111111",
  email: "system@facilis.invalid",
  roles: ["admin"],
  permissions: [],
};
const JOBS_ACCOUNT: ServiceAccount = {
  ...SYSTEM_ACCOUNT,
  userId: "22222222-2222-2222-2222-222222222222",
  email: "jobs@facilis.invalid",
};
const ACCOUNTS: ResolvedServiceAccounts = { system: SYSTEM_ACCOUNT, jobs: JOBS_ACCOUNT };

beforeEach(() => {
  resolveServiceAccounts.mockReset();
  runWithPolicyScope.mockReset();
  runWithPolicyScope.mockImplementation(
    (_db: unknown, _scope: unknown, fn: (tx: unknown) => Promise<unknown>) => fn(SCOPED_TX),
  );
});

describe("resolveBootServiceAccounts", () => {
  it("returns the resolved accounts without a warning", async () => {
    resolveServiceAccounts.mockResolvedValue(ACCOUNTS);
    const warnings: ManifestWarning[] = [];

    await expect(
      resolveBootServiceAccounts(FAKE_DB, PROJECT_CONFIG, warnings, TENANT),
    ).resolves.toEqual(ACCOUNTS);
    // The resolver runs in the tenant scope and sees the normalised auth config,
    // with both emails defaulted.
    expect(runWithPolicyScope).toHaveBeenCalledWith(
      FAKE_DB,
      { tenantId: TENANT },
      expect.any(Function),
    );
    expect(resolveServiceAccounts).toHaveBeenCalledWith(
      SCOPED_TX,
      expect.objectContaining({
        defaultRole: "user",
        serviceAccounts: { system: "system@facilis.invalid", jobs: "jobs@facilis.invalid" },
      }),
    );
    expect(warnings).toEqual([]);
  });

  it("turns a ServiceAccountError into service_account_unavailable, naming the code", async () => {
    resolveServiceAccounts.mockRejectedValue(
      new ServiceAccountError("service_account_missing", "No user row for jobs@facilis.invalid."),
    );
    const warnings: ManifestWarning[] = [];

    // Never a failed boot: the elevation fails closed, the request keeps serving.
    await expect(
      resolveBootServiceAccounts(FAKE_DB, PROJECT_CONFIG, warnings, TENANT),
    ).resolves.toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      code: "service_account_unavailable",
      message: expect.stringContaining("service_account_missing"),
    });
    expect(warnings[0]?.message).toContain("jobs@facilis.invalid");
  });

  it("turns any other resolution failure into the same warning", async () => {
    resolveServiceAccounts.mockRejectedValue(new Error("connection refused"));
    const warnings: ManifestWarning[] = [];

    await expect(
      resolveBootServiceAccounts(FAKE_DB, PROJECT_CONFIG, warnings, TENANT),
    ).resolves.toBeNull();
    expect(warnings[0]).toMatchObject({
      code: "service_account_unavailable",
      message: expect.stringContaining("connection refused"),
    });
  });
});
