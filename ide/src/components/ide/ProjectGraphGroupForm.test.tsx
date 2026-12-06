// Static-render tests for the feature-group form: the current name, the existing groups as
// chips and the automatic reset, which stays disabled unless the node is pinned.

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initI18n, setLocale, t } from "@/i18n";
import { ProjectGraphGroupForm } from "./ProjectGraphGroupForm";

function render(overridden: boolean): string {
  return renderToStaticMarkup(
    <ProjectGraphGroupForm
      nodeId="route:GET /api/auth/login"
      group="auth"
      groups={["auth", "todos"]}
      overridden={overridden}
      onSetGroup={vi.fn()}
      onDone={vi.fn()}
    />,
  );
}

beforeEach(() => {
  initI18n();
  setLocale("en");
});

describe("ProjectGraphGroupForm", () => {
  it("offers the current name, existing groups and the apply/reset actions", () => {
    const html = render(true);
    expect(html).toContain('data-testid="project-graph-group-form"');
    expect(html).toContain('value="auth"');
    expect(html).toContain(t("projectGraph.group.placeholder"));
    expect(html).toContain(">todos<");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain(t("projectGraph.group.dialogExisting"));
    expect(html).toContain(t("projectGraph.group.apply"));
    expect(html).toContain(t("projectGraph.group.reset"));
  });

  it("enables the automatic reset only on a manual override", () => {
    expect(render(false)).toContain('disabled=""');
    expect(render(true)).not.toContain('disabled=""');
  });
});
