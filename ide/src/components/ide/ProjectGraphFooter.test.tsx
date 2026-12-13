// The footer's layout hint (#346): a folder the analysis withheld must be visible, because a
// silent omission is exactly how a moved tree goes unnoticed. Static render: the hint is text.

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { initI18n, setLocale, t } from "@/i18n";
import { ProjectGraphFooter } from "./ProjectGraphFooter";

function render(layoutHints: { folder: string; files: number }[], layoutInvalid = false): string {
  return renderToStaticMarkup(
    <ProjectGraphFooter
      stats={null}
      diagnostics={[]}
      layoutInvalid={layoutInvalid}
      layoutHints={layoutHints}
    />,
  );
}

beforeEach(() => {
  initI18n();
  setLocale("en");
});

describe("ProjectGraphFooter layout hint", () => {
  it("lists the withheld folders", () => {
    const html = render([
      { folder: "database", files: 2 },
      { folder: "i18n", files: 2 },
    ]);
    expect(html).toContain('data-testid="project-graph-layout-hint"');
    expect(html).toContain("database/, i18n/");
    expect(html).toContain("db/, server/, src/, locales/");
    expect(html).toContain(t("projectGraph.diagnostics"));
  });

  it("renders nothing when every folder is analyzed", () => {
    expect(render([])).not.toContain("project-graph-layout-hint");
  });

  it("keeps the saved-layout warning separate", () => {
    const html = render([], true);
    expect(html).toContain(t("projectGraph.layoutInvalid"));
    expect(html).not.toContain("project-graph-layout-hint");
  });
});
