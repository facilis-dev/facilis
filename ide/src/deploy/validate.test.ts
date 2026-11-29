import { describe, expect, it } from "vitest";
import { DeploymentError, validateDeployment } from "./validate";

function issuesOf(run: () => unknown): string {
  try {
    run();
    return "";
  } catch (error) {
    if (!(error instanceof DeploymentError)) return "not a DeploymentError";
    return error.issues.join("\n");
  }
}

describe("deployment config validation", () => {
  it("accepts an empty config (the open profile)", () => {
    expect(validateDeployment({})).toEqual({});
  });

  it("accepts a full managed config", () => {
    const config = {
      schemaVersion: 1,
      profile: "managed",
      company: { name: "Acme", domain: "facilis.acme.example" },
      packages: {
        registry: "https://npm.acme.example",
        allow: ["react"],
        installScripts: "deny",
        lockfile: "required",
      },
      projects: {
        admission: "facilis-only",
        imports: { folder: false, git: false, share: false },
        exports: { git: true },
        gitProxy: "same-origin",
        gitOAuth: { github: { clientId: "Iv1.facilis" } },
        preview: { origin: "https://preview.facilis.acme.example" },
        shell: "run-only",
      },
      ai: { mode: "off", providers: [] },
      skills: { allow: [] },
      network: {
        connect: [],
        egress: { enabled: true, targets: [{ id: "crm", origin: "https://crm.acme.example" }] },
      },
      updates: { channel: "approved", baseline: "2026.11" },
    };
    expect(validateDeployment(config)).toBe(config);
  });

  it("rejects unknown keys instead of ignoring a typo", () => {
    const issues = issuesOf(() => validateDeployment({ profile: "open", extra: true }));
    expect(issues).toContain("deployment.extra: unknown key");
  });

  it("rejects an unknown nested key", () => {
    const issues = issuesOf(() =>
      validateDeployment({ packages: { allow: [], allowed: ["react"] } }),
    );
    expect(issues).toContain("deployment.packages.allowed: unknown key");
  });

  it("rejects a non-object document", () => {
    expect(issuesOf(() => validateDeployment([]))).toContain("expected a JSON object");
  });

  it("rejects an unknown profile", () => {
    const issues = issuesOf(() => validateDeployment({ profile: "enterprise" }));
    expect(issues).toContain("deployment.profile: expected one of open, managed");
  });

  it("rejects a non-URL registry", () => {
    const issues = issuesOf(() =>
      validateDeployment({ packages: { registry: "npm.acme.example" } }),
    );
    expect(issues).toContain("deployment.packages.registry: expected an absolute http(s) URL");
  });

  it("rejects a non-boolean import flag", () => {
    const issues = issuesOf(() => validateDeployment({ projects: { imports: { git: "yes" } } }));
    expect(issues).toContain("deployment.projects.imports.git: expected a boolean");
  });

  it("rejects the retired npm import flag", () => {
    const issues = issuesOf(() => validateDeployment({ projects: { imports: { npm: true } } }));
    expect(issues).toContain("deployment.projects.imports.npm: unknown key");
  });

  it("rejects a non-boolean export flag", () => {
    expect(issuesOf(() => validateDeployment({ projects: { exports: { git: "yes" } } }))).toContain(
      "deployment.projects.exports.git: expected a boolean",
    );
  });

  it("rejects an unknown export kind instead of ignoring it", () => {
    expect(issuesOf(() => validateDeployment({ projects: { exports: { svn: true } } }))).toContain(
      "deployment.projects.exports.svn: unknown key",
    );
  });

  it("accepts a same-origin git proxy and an absolute one", () => {
    expect(validateDeployment({ projects: { gitProxy: "same-origin" } })).toEqual({
      projects: { gitProxy: "same-origin" },
    });
    expect(
      validateDeployment({ projects: { gitProxy: "https://git-proxy.acme.example" } }),
    ).toEqual({ projects: { gitProxy: "https://git-proxy.acme.example" } });
  });

  it("rejects a git proxy that is neither same-origin nor a URL", () => {
    expect(issuesOf(() => validateDeployment({ projects: { gitProxy: "git-proxy" } }))).toContain(
      "deployment.projects.gitProxy: expected 'same-origin' or an absolute http(s) URL",
    );
  });

  it("accepts a GitHub OAuth client id and rejects an empty one", () => {
    expect(
      validateDeployment({ projects: { gitOAuth: { github: { clientId: "Iv1.facilis" } } } }),
    ).toEqual({ projects: { gitOAuth: { github: { clientId: "Iv1.facilis" } } } });
    expect(
      issuesOf(() => validateDeployment({ projects: { gitOAuth: { github: { clientId: " " } } } })),
    ).toContain(
      "deployment.projects.gitOAuth.github.clientId: expected a non-empty client id without spaces",
    );
  });

  it("requires the github entry when gitOAuth is configured", () => {
    expect(issuesOf(() => validateDeployment({ projects: { gitOAuth: {} } }))).toContain(
      "deployment.projects.gitOAuth.github: required",
    );
  });

  it("rejects a gateway that is not a URL", () => {
    const issues = issuesOf(() => validateDeployment({ ai: { gateway: "llm" } }));
    expect(issues).toContain("deployment.ai.gateway: expected an absolute http(s) URL");
  });

  it("rejects an unsupported schemaVersion", () => {
    const issues = issuesOf(() => validateDeployment({ schemaVersion: 2 }));
    expect(issues).toContain("deployment.schemaVersion: only 1 is supported");
  });

  it("rejects unknown keys in the egress gate and its targets", () => {
    expect(
      issuesOf(() => validateDeployment({ network: { egress: { enabled: true, mode: "on" } } })),
    ).toContain("deployment.network.egress.mode: unknown key");
    expect(
      issuesOf(() =>
        validateDeployment({
          network: {
            egress: { targets: [{ id: "crm", origin: "https://crm.acme.example", methods: [] }] },
          },
        }),
      ),
    ).toContain("deployment.network.egress.targets.0.methods: unknown key");
  });

  it("rejects a non-boolean egress switch and a non-array target list", () => {
    expect(
      issuesOf(() => validateDeployment({ network: { egress: { enabled: "yes" } } })),
    ).toContain("deployment.network.egress.enabled: expected a boolean");
    expect(issuesOf(() => validateDeployment({ network: { egress: { targets: {} } } }))).toContain(
      "deployment.network.egress.targets: expected an array of objects",
    );
  });

  it("rejects a target that is not an object, and non-string ids/origins", () => {
    expect(
      issuesOf(() => validateDeployment({ network: { egress: { targets: ["crm"] } } })),
    ).toContain("deployment.network.egress.targets.0: expected an object");
    const issues = issuesOf(() =>
      validateDeployment({ network: { egress: { targets: [{ id: 1, origin: 2 }] } } }),
    );
    expect(issues).toContain("deployment.network.egress.targets.0.id: expected a string");
    expect(issues).toContain("deployment.network.egress.targets.0.origin: expected a string");
  });

  it("rejects an empty string in an allowlist", () => {
    const issues = issuesOf(() => validateDeployment({ packages: { allow: [""] } }));
    expect(issues).toContain("deployment.packages.allow: expected an array of non-empty strings");
  });
});
