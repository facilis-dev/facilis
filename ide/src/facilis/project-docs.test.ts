// The documentation a generated project ships (issue #255, D-235): one GUIDE.md for all four
// templates, a DESIGN.md in each, and the three-file docs/ set in the full-stack ones.
//
// This is the drift guard. The guide is written from a single constant, DESIGN.md is carried
// by the four examples and the docs set by one module; a reviewer should never have to diff
// those copies by hand, and a template that loses one of them fails here.

import { describe, expect, it } from "vitest";
import { createDocsTemplate } from "./docs-template";
import { createFacilisTemplate } from "./facilis-template";
import { PROJECT_DOCS } from "./project-docs";
import { GUIDE_MD } from "./project-guide";
import { createShowcaseTemplate } from "./showcase-template";
import { createStarterTemplate } from "./starter-template";

const templates = {
  todo: createFacilisTemplate(),
  showcase: createShowcaseTemplate(),
  docs: createDocsTemplate(),
  starter: createStarterTemplate(),
} as const;

const FULL_STACK = ["todo", "starter"] as const;
const STATIC = ["showcase", "docs"] as const;
const DOC_FILES = ["docs/ARCHITECTURE.md", "docs/AUTH.md", "docs/DECISIONS.md"] as const;

describe("the shared build guide", () => {
  it("ships in every template, byte-identical and from the one constant", () => {
    for (const [key, template] of Object.entries(templates)) {
      expect(template.files["GUIDE.md"], key).toBe(GUIDE_MD);
    }
  });

  it("covers the five sections, each naming the files its recipe touches", () => {
    for (const heading of [
      "## The four shapes",
      "## Vetrina style",
      "## Docs organization",
      "## Growing into another shape",
      "## Tips and tricks",
    ]) {
      expect(GUIDE_MD).toContain(heading);
    }
    // The four shapes name their shipped files, not a generic description.
    for (const path of [
      "src/components/page-hero.tsx",
      "cta-band.tsx",
      "src/content/docs/",
      "src/pages/todos.tsx",
      "server/routes/api/todos/",
      "src/pages/dashboard.tsx",
    ]) {
      expect(GUIDE_MD, path).toContain(path);
    }
    // The growth matrix names the exact files a step touches.
    for (const path of [
      "src/pages/home.tsx",
      "src/lib/docs.ts",
      "src/pages/catch-all.tsx",
      "db/schema.ts",
      "vite.config.ts",
    ]) {
      expect(GUIDE_MD, path).toContain(path);
    }
    expect(GUIDE_MD).toContain("prerender({ routes:");
  });

  it("names the shipped feature every tip relies on", () => {
    for (const token of [
      "Undo this turn",
      "Activity trace",
      "Run and Preview",
      "D-181",
      "D-186",
      "D-185",
      "D-043",
      "t()",
    ]) {
      expect(GUIDE_MD, token).toContain(token);
    }
  });
});

describe("DESIGN.md", () => {
  it("ships in all four templates, byte-identical and with the fill-in preamble", () => {
    const bodies = Object.entries(templates).map(([key, template]) => {
      const body = template.files["DESIGN.md"];
      expect(body, key).toBeDefined();
      return body ?? "";
    });
    // One token contract: the copies in the examples are the same file (D-185).
    expect(new Set(bodies).size).toBe(1);
    const design = bodies[0] ?? "";
    expect(design).toContain("Fill this in as the app grows");
    expect(design).toContain("## Tokens");
    expect(design).toContain("src/styles.css");
    // The preamble must not name a preset: a project with no brief still asks for one (D-228).
    expect(design.slice(0, design.indexOf("## Tokens"))).not.toMatch(/institutional|editorial/);
  });
});

describe("the full-stack docs set", () => {
  it("ships the three docs in both full-stack templates, byte-identical", () => {
    for (const key of FULL_STACK) {
      const files = templates[key].files;
      for (const path of DOC_FILES) {
        expect(files[path], key + " " + path).toBe(PROJECT_DOCS[path]);
      }
    }
  });

  it("links the docs set and the guide from README.md", () => {
    for (const key of FULL_STACK) {
      const readme = templates[key].files["README.md"] ?? "";
      expect(readme, key).toContain("(./GUIDE.md)");
      for (const path of DOC_FILES) {
        expect(readme, key + " " + path).toContain("(./" + path + ")");
      }
      expect(readme, key).toContain("(./DESIGN.md)");
    }
  });

  it("is not shipped by a static template, which links the guide instead", () => {
    for (const key of STATIC) {
      const files = templates[key].files;
      for (const path of DOC_FILES) {
        expect(files, key).not.toHaveProperty(path);
      }
      expect(files["README.md"], key).toContain("(./GUIDE.md)");
    }
  });

  it("describes the server contract a handler must declare", () => {
    const architecture = templates.todo.files["docs/ARCHITECTURE.md"] ?? "";
    expect(architecture).toContain("defineAuthorizedHandler");
    expect(architecture).toContain("dbTables");
    const auth = templates.starter.files["docs/AUTH.md"] ?? "";
    expect(auth).toContain("facilis.config.ts");
    expect(auth).toContain("role_permissions");
    expect(templates.starter.files["docs/DECISIONS.md"]).toContain("## Format");
  });
});
