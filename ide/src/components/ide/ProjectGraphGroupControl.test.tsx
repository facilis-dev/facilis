// Static-render tests for the inspector's feature-group control (#194): the rule and its
// evidence stay visible, while the editor itself moves behind a button (a modal, not a datalist
// over the sections below it).

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n, setLocale, t } from "@/i18n";
import type { DomainAssignment } from "@/facilis/graph-surface/domains.ts";
import { ProjectGraphGroupControl } from "./ProjectGraphGroupControl";

function render(assignment: DomainAssignment): string {
  return renderToStaticMarkup(
    <ProjectGraphGroupControl
      nodeId="route:GET /api/auth/login"
      assignment={assignment}
      groups={["auth", "todos"]}
      onSetGroup={vi.fn()}
    />,
  );
}

beforeEach(() => {
  initI18n();
  setLocale("en");
});

describe("ProjectGraphGroupControl", () => {
  it("shows the group, the reason and the evidence that chose it", () => {
    const html = render({
      group: "auth",
      reason: "route-path",
      evidence: "/api/auth/login",
    });
    expect(html).toContain('data-testid="project-graph-group-control"');
    expect(html).toContain(t("projectGraph.group.title"));
    expect(html).toContain(">auth<");
    expect(html).toContain(t("projectGraph.group.reason.routePath"));
    expect(html).toContain("/api/auth/login");
  });

  it("opens the editor from a button instead of an inline datalist", () => {
    const html = render({ group: "core", reason: "core", evidence: null });
    expect(html).toContain('data-testid="project-graph-group-change"');
    expect(html).toContain(t("projectGraph.group.change"));
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain("<datalist");
    expect(html).not.toContain(t("projectGraph.group.apply"));
  });
});
