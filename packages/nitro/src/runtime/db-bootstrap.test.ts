import { beforeEach, describe, expect, it, vi } from "vitest";

const resolveServiceAccounts = vi.hoisted(() => vi.fn());

vi.mock("#facilis/config", () => ({ projectRoot: "/tmp/facilis-db-bootstrap-test" }));
vi.mock("#facilis/db-views", () => ({ default: [] }));
vi.mock("@facilis.dev/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@facilis.dev/auth")>();
  return { ...actual, resolveServiceAccounts };
});

import { defineConfig, type FacilisConfig, type ManifestWarning } from "@facilis.dev/core";
import { ServiceAccountError, type ResolvedServiceAccounts } from "@facilis.dev/auth";
import type { FacilisDb, ServiceAccount } from "@facilis.dev/db";

import { resolveBootServiceAccounts } from "./db-bootstrap.ts";

// The boot resolver reads through the definer surface, so it takes the root client, not a
// policy-scoped transaction (D-20261212-authentication-reads-are-a-definer-surface).
const ROOT_CLIENT = { root: true };
const FAKE_DB = { driver: "pglite", db: ROOT_CLIENT } as unknown as FacilisDb;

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
});

describe("resolveBootServiceAccounts", () => {
  it("returns the resolved accounts without a warning", async () => {
    resolveServiceAccounts.mockResolvedValue(ACCOUNTS);
    const warnings: ManifestWarning[] = [];

    await expect(resolveBootServiceAccounts(FAKE_DB, PROJECT_CONFIG, warnings)).resolves.toEqual(
      ACCOUNTS,
    );
    // The resolver runs on the root client through the definer surface and sees the
    // normalised auth config, with both emails defaulted.
    expect(resolveServiceAccounts).toHaveBeenCalledWith(
      ROOT_CLIENT,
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
    await expect(resolveBootServiceAccounts(FAKE_DB, PROJECT_CONFIG, warnings)).resolves.toBeNull();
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

    await expect(resolveBootServiceAccounts(FAKE_DB, PROJECT_CONFIG, warnings)).resolves.toBeNull();
    expect(warnings[0]).toMatchObject({
      code: "service_account_unavailable",
      message: expect.stringContaining("connection refused"),
    });
  });
});
