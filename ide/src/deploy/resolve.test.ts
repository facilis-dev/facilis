import { describe, expect, it } from "vitest";
import { openDeployment, resolveDeployment } from "./resolve";
import type { DeploymentInput } from "./types";

function managed(overrides: DeploymentInput = {}): DeploymentInput {
  return {
    profile: "managed",
    company: { name: "Acme", domain: "facilis.acme.example" },
    packages: { registry: "https://npm.acme.example" },
    projects: { preview: { origin: "https://preview.facilis.acme.example" } },
    ...overrides,
  };
}

function errorOf(run: () => unknown): string {
  try {
    run();
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : "not an Error";
  }
}

describe("deployment resolution", () => {
  it("the open profile keeps today's defaults", () => {
    const d = openDeployment();
    expect(d.profile).toBe("open");
    expect(d.packages.registry).toBeNull();
    expect(d.projects.imports).toEqual({ folder: true, git: true, share: true });
    expect(d.projects.exports).toEqual({ git: true });
    expect(d.projects.gitProxy).toBe("same-origin");
    expect(d.projects.gitOAuth.githubClientId).toBeNull();
    expect(d.projects.admission).toBe("any");
    expect(d.ai.mode).toBe("byo");
    expect(d.updates.channel).toBe("latest");
    // The dev-only egress bridge is never mounted unless an operator opts in (D-229).
    expect(d.network.egress).toEqual({ enabled: false, targets: [] });
  });

  it("managed defaults are restrictive", () => {
    const d = resolveDeployment(managed());
    expect(d.projects.admission).toBe("facilis-only");
    expect(d.projects.imports).toEqual({ folder: false, git: false, share: false });
    // Push is opt-in: a managed build never sends the company's code out by default.
    expect(d.projects.exports).toEqual({ git: false });
    expect(d.projects.gitProxy).toBeNull();
    expect(d.projects.gitOAuth.githubClientId).toBeNull();
    expect(d.ai.mode).toBe("off");
    expect(d.packages.lockfile).toBe("required");
    expect(d.updates.channel).toBe("approved");
    expect(d.network.egress).toEqual({ enabled: false, targets: [] });
  });

  it("strips a trailing slash from registry and preview origin", () => {
    const d = resolveDeployment(
      managed({
        packages: { registry: "https://npm.acme.example/" },
        projects: { preview: { origin: "https://preview.facilis.acme.example/" } },
      }),
    );
    expect(d.packages.registry).toBe("https://npm.acme.example");
    expect(d.projects.preview.origin).toBe("https://preview.facilis.acme.example");
  });

  it("requires a registry in a managed build", () => {
    expect(errorOf(() => resolveDeployment(managed({ packages: {} })))).toContain(
      "packages.registry: required in a managed build",
    );
  });

  it("requires an isolated preview origin in a managed build", () => {
    expect(errorOf(() => resolveDeployment(managed({ projects: {} })))).toContain(
      "projects.preview.origin: required in a managed build",
    );
  });

  it("refuses a preview origin on the deployment origin", () => {
    const message = errorOf(() =>
      resolveDeployment(
        managed({ projects: { preview: { origin: "https://facilis.acme.example" } } }),
      ),
    );
    expect(message).toContain("projects.preview.origin: must differ from the deployment origin");
  });

  it("requires providers when AI is byo", () => {
    const message = errorOf(() => resolveDeployment(managed({ ai: { mode: "byo" } })));
    expect(message).toContain("ai.providers: required when ai.mode is 'byo'");
  });

  it("accepts an allowlisted provider", () => {
    const d = resolveDeployment(managed({ ai: { mode: "byo", providers: ["anthropic"] } }));
    expect(d.ai.providers).toEqual(["anthropic"]);
  });

  it("refuses the custom provider (it has no fixed host)", () => {
    const message = errorOf(() =>
      resolveDeployment(managed({ ai: { mode: "byo", providers: ["custom"] } })),
    );
    expect(message).toContain("ai.providers: 'custom' has no fixed host");
  });

  it("requires a gateway URL when the mode is gateway", () => {
    const message = errorOf(() => resolveDeployment(managed({ ai: { mode: "gateway" } })));
    expect(message).toContain("ai.gateway: required when ai.mode is 'gateway'");
  });

  it("refuses import paths in a managed build", () => {
    const message = errorOf(() =>
      resolveDeployment(
        managed({
          projects: {
            preview: { origin: "https://preview.facilis.acme.example" },
            imports: { git: true },
          },
        }),
      ),
    );
    expect(message).toContain("projects.imports.git: must stay false in a managed build");
  });

  it("refuses git write-back without a reachable host", () => {
    const message = errorOf(() =>
      resolveDeployment(
        managed({
          projects: {
            preview: { origin: "https://preview.facilis.acme.example" },
            exports: { git: true },
          },
        }),
      ),
    );
    expect(message).toContain("network.connect: required when projects.exports.git is enabled");
  });

  it("accepts git write-back once a host is declared", () => {
    const d = resolveDeployment(
      managed({
        projects: {
          preview: { origin: "https://preview.facilis.acme.example" },
          exports: { git: true },
        },
        network: { connect: ["https://gitlab.acme.example"] },
      }),
    );
    expect(d.projects.exports).toEqual({ git: true });
    expect(d.network.connect).toEqual(["https://gitlab.acme.example"]);
  });

  it("refuses a git proxy with no enabled direction", () => {
    const message = errorOf(() =>
      resolveDeployment(
        managed({
          projects: {
            preview: { origin: "https://preview.facilis.acme.example" },
            gitProxy: "same-origin",
          },
        }),
      ),
    );
    expect(message).toContain(
      "projects.gitProxy: requires projects.imports.git or projects.exports.git",
    );
  });

  it("requires the proxy origin in network.connect when it is not same-origin", () => {
    const message = errorOf(() =>
      resolveDeployment(
        managed({
          projects: {
            preview: { origin: "https://preview.facilis.acme.example" },
            exports: { git: true },
            gitProxy: "https://git-proxy.acme.example",
          },
          network: { connect: ["https://npm.acme.example"] },
        }),
      ),
    );
    expect(message).toContain(
      "network.connect: must include the projects.gitProxy origin (https://git-proxy.acme.example)",
    );
  });

  it("accepts a same-origin git proxy for a push-only managed build", () => {
    const d = resolveDeployment(
      managed({
        projects: {
          preview: { origin: "https://preview.facilis.acme.example" },
          exports: { git: true },
          gitProxy: "same-origin/",
        },
        network: { connect: ["https://npm.acme.example"] },
      }),
    );
    expect(d.projects.gitProxy).toBe("same-origin");
    expect(d.projects.exports).toEqual({ git: true });
  });

  it("resolves a GitHub OAuth client id for the device flow", () => {
    const d = resolveDeployment({
      profile: "open",
      projects: { gitOAuth: { github: { clientId: " Iv1.facilis " } } },
    });
    expect(d.projects.gitOAuth.githubClientId).toBe("Iv1.facilis");
  });

  it("refuses a GitHub OAuth app without a proxy or a direction", () => {
    expect(
      errorOf(() =>
        resolveDeployment({
          profile: "managed",
          company: { name: "Acme", domain: "facilis.acme.example" },
          packages: { registry: "https://npm.acme.example" },
          projects: {
            preview: { origin: "https://preview.facilis.acme.example" },
            gitOAuth: { github: { clientId: "Iv1.facilis" } },
          },
        }),
      ),
    ).toContain("projects.gitOAuth: requires projects.gitProxy");

    expect(
      errorOf(() =>
        resolveDeployment({
          profile: "open",
          projects: {
            imports: { git: false },
            exports: { git: false },
            gitOAuth: { github: { clientId: "Iv1.facilis" } },
          },
        }),
      ),
    ).toContain("projects.gitOAuth: requires projects.imports.git or projects.exports.git");
  });

  it("accepts a push-only GitHub OAuth app on a same-origin proxy", () => {
    const d = resolveDeployment(
      managed({
        projects: {
          preview: { origin: "https://preview.facilis.acme.example" },
          exports: { git: true },
          gitProxy: "same-origin",
          gitOAuth: { github: { clientId: "Iv1.facilis" } },
        },
        network: { connect: ["https://npm.acme.example"] },
      }),
    );
    expect(d.projects.gitOAuth.githubClientId).toBe("Iv1.facilis");
  });

  it("refuses providers when AI is off", () => {
    const message = errorOf(() =>
      resolveDeployment(managed({ ai: { mode: "off", providers: ["anthropic"] } })),
    );
    expect(message).toContain("ai.providers: meaningless when ai.mode is 'off'");
  });

  it("freezes the resolved profile", () => {
    const d = resolveDeployment(managed());
    expect(Object.isFrozen(d)).toBe(true);
    expect(Object.isFrozen(d.packages.allow)).toBe(true);
    expect(Object.isFrozen(d.network.egress)).toBe(true);
    expect(Object.isFrozen(d.network.egress.targets)).toBe(true);
  });

  it("resolves a declared egress gate and keeps its canonical origins", () => {
    const d = resolveDeployment(
      managed({
        network: {
          egress: {
            enabled: true,
            targets: [
              { id: "crm", origin: "https://crm.acme.example" },
              { id: "api", origin: "http://127.0.0.1:8080" },
            ],
          },
        },
      }),
    );
    expect(d.network.egress).toEqual({
      enabled: true,
      targets: [
        { id: "crm", origin: "https://crm.acme.example" },
        { id: "api", origin: "http://127.0.0.1:8080" },
      ],
    });
  });

  it("refuses an egress target that is not an exact http(s) origin", () => {
    for (const origin of [
      "crm.acme.example",
      "ftp://crm.acme.example",
      "https://crm.acme.example/",
      "https://crm.acme.example/v1",
      "https://crm.acme.example?x=1",
      "https://crm.acme.example#frag",
      "https://user:pass@crm.acme.example",
      "https://crm.acme.example:443",
    ]) {
      expect(
        errorOf(() =>
          resolveDeployment(
            managed({ network: { egress: { enabled: true, targets: [{ id: "crm", origin }] } } }),
          ),
        ),
      ).toContain("network.egress.targets: expected an exact http(s) origin");
    }
  });

  it("checks egress targets even when the gate is disabled", () => {
    expect(
      errorOf(() =>
        resolveDeployment(
          managed({
            network: {
              egress: {
                enabled: false,
                targets: [{ id: "crm", origin: "https://crm.acme.example/" }],
              },
            },
          }),
        ),
      ),
    ).toContain("network.egress.targets: expected an exact http(s) origin");
  });

  it("refuses duplicate egress ids and origins", () => {
    expect(
      errorOf(() =>
        resolveDeployment(
          managed({
            network: {
              egress: {
                targets: [
                  { id: "crm", origin: "https://crm.acme.example" },
                  { id: "crm", origin: "https://other.acme.example" },
                ],
              },
            },
          }),
        ),
      ),
    ).toContain('network.egress.targets: duplicate id "crm"');
    expect(
      errorOf(() =>
        resolveDeployment(
          managed({
            network: {
              egress: {
                targets: [
                  { id: "crm", origin: "https://crm.acme.example" },
                  { id: "crm-api", origin: "https://crm.acme.example" },
                ],
              },
            },
          }),
        ),
      ),
    ).toContain('network.egress.targets: duplicate origin "https://crm.acme.example"');
  });
});
