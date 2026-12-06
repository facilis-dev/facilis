// The auth panel reads the tab session token, not a mount-time copy (issue #313). ide/
// ships no jsdom: the panel is rendered to a static string (the PushRemoteFields pattern).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { initI18n, setLocale, t } from "@/i18n";
import { setGitHubSessionToken } from "@/vv/github-oauth";
import type { GitAuthTarget } from "@/vv/git-provider";
import { GitAuthPanel } from "./GitAuthPanel";

const noop = () => {};

vi.mock("@/deploy/current", () => ({
  deployment: { profile: "open" },
  githubOAuthClientId: () => "Iv1.test",
}));

vi.mock("@/vv/git-remote", () => ({
  proxyBase: () => "https://ide.example/git-proxy",
}));

function render(target: GitAuthTarget): string {
  return renderToStaticMarkup(
    <GitAuthPanel
      target={target}
      token=""
      username=""
      busy={false}
      write
      onToken={noop}
      onUsername={noop}
    />,
  );
}

beforeEach(() => {
  initI18n();
  setLocale("en");
  setGitHubSessionToken(null);
});

afterEach(() => {
  setGitHubSessionToken(null);
});

describe("GitAuthPanel", () => {
  it("shows the signed-in state instead of asking for credentials", () => {
    setGitHubSessionToken("gho_test");
    const html = render({ kind: "github" });
    expect(html).toContain(t("github.signedIn"));
    expect(html).not.toContain(t("github.signIn"));
    expect(html).not.toContain('type="password"');
  });

  it("offers the device flow when the tab is signed out", () => {
    const html = render({ kind: "github" });
    expect(html).toContain(t("github.signIn"));
    expect(html).not.toContain(t("github.signedIn"));
  });

  it("explains that a GitHub session does not cover another host", () => {
    setGitHubSessionToken("gho_test");
    const html = render({ kind: "token", provider: "gitlab" });
    expect(html).toContain(t("gitAuth.sessionOtherHost"));
    expect(html).toContain('type="password"');
  });
});
