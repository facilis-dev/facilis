// The Source Control header is the only entry point in the panel; the dialog used to be
// palette-only (issue #313). Static markup, no jsdom: the body stays collapsed so the
// commit box never renders, and the header is what we assert on.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { initI18n, setLocale, t } from "@/i18n";
import type { RepoState, ScmSession } from "@/vv/scm-session";
import { RepoSection } from "./SourceControlRepoSection";

const mocks = vi.hoisted(() => ({ proxy: "https://ide.example/git-proxy" as string | null }));

vi.mock("@/vv/git-remote", () => ({ proxyBase: () => mocks.proxy }));

const noop = () => {};

const repo: RepoState = {
  root: "/project",
  name: "project",
  isRepo: true,
  checking: false,
  busy: false,
  currentBranch: "main",
  branches: ["main"],
  staged: [],
  changes: [],
  history: [],
  commitMessage: "",
  error: null,
};

function render(): string {
  return renderToStaticMarkup(
    <RepoSection
      repo={repo}
      scm={{} as unknown as ScmSession}
      active
      collapsible
      collapsed
      onToggle={noop}
      onOpenChange={noop}
      onOpenFile={noop}
      onOpenGraph={noop}
      onCommit={noop}
      configured={false}
      generate={async () => ({ ok: false, failure: { reason: "empty" } })}
      onNewBranch={noop}
      onDiscard={noop}
      onDiscardAll={noop}
    />,
  );
}

beforeEach(() => {
  initI18n();
  setLocale("en");
  mocks.proxy = "https://ide.example/git-proxy";
});

describe("RepoSection remotes entry", () => {
  it("opens the git remote dialog from the header", () => {
    const html = render();
    expect(html).toContain(`aria-label="${t("scm.remotes")}"`);
  });

  it("is absent when the deployment compiled real git out", () => {
    mocks.proxy = null;
    expect(render()).not.toContain(`aria-label="${t("scm.remotes")}"`);
  });

  it("stays off a root the dialog does not drive", () => {
    const html = renderToStaticMarkup(
      <RepoSection
        repo={repo}
        scm={{} as unknown as ScmSession}
        active={false}
        collapsible
        collapsed
        onToggle={noop}
        onOpenChange={noop}
        onOpenFile={noop}
        onOpenGraph={noop}
        onCommit={noop}
        configured={false}
        generate={async () => ({ ok: false, failure: { reason: "empty" } })}
        onNewBranch={noop}
        onDiscard={noop}
        onDiscardAll={noop}
      />,
    );
    expect(html).not.toContain(`aria-label="${t("scm.remotes")}"`);
  });
});
