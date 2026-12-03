// The page half of the scaffold tool (issue #264): a page file built from the primitives the
// OPEN PROJECT actually ships, plus the route entry, the nav entry and the i18n keys its
// template requires. Nothing here assumes a template: the todo app has Page + EmptyState, the
// showcase template has neither, and the generated page is valid in both.

import { refused, type ScaffoldAttempt } from "./scaffold-types";

const SEGMENT = /^[a-z0-9][a-z0-9-]*$/;

export interface PagePlan {
  readonly slug: string;
  readonly component: string;
  readonly routePath: string;
  readonly filePath: string;
  readonly content: string;
  /** Keys the page needs, in catalogue order. */
  readonly keys: Readonly<Record<string, string>>;
}

export interface PageInput {
  readonly path: string;
  readonly title?: string | undefined;
  /** `src/components/ui/page.tsx` exists in the project. */
  readonly pagePrimitive: boolean;
  /** `src/components/ui/empty-state.tsx` exists in the project. */
  readonly emptyState: boolean;
  /** The project translates through `src/lib/i18n.tsx` rather than the core subpath. */
  readonly libI18n: boolean;
  /** A nav entry will be written, so its key belongs in the catalogue too. */
  readonly nav: boolean;
}

/** `todo-archive` → `Todo archive`: sentence case, the UI copy convention of the templates. */
function humanTitle(slug: string): string {
  const words = slug.split("-").filter((word) => word.length > 0);
  const first = words[0] ?? slug;
  return [first.charAt(0).toUpperCase() + first.slice(1), ...words.slice(1)].join(" ");
}

/** `todo-archive` → `TodoArchivePage`. */
function componentName(slug: string): string {
  const pascal = slug
    .split("-")
    .filter((word) => word.length > 0)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
  return pascal + "Page";
}

/** The SPA path as `{slug, routePath}`, or the reason it is not a static page route. */
export function pageTarget(path: string): ScaffoldAttempt<{ slug: string; routePath: string }> {
  const trimmed = path.trim();
  const bare = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;
  if (bare.length === 0) return refused("invalid-path", "path is required, e.g. /todos/archive");
  if (/[?#\\\s%:]/.test(bare) || bare.includes("[")) {
    return refused("invalid-path", "a page route is a static path: no parameter, query or escape.");
  }
  if (bare.endsWith("/") || bare.includes("//")) {
    return refused("invalid-path", "path must not end with a slash or contain an empty segment.");
  }
  const segments = bare.split("/");
  for (const segment of segments) {
    if (!SEGMENT.test(segment)) {
      return refused(
        "invalid-path",
        '"' + segment + '" is not a kebab-case path segment (lowercase letters, digits, dashes).',
      );
    }
  }
  return { ok: true, value: { slug: segments.join("-"), routePath: "/" + segments.join("/") } };
}

/** The page file for the open project's primitives (facts in, source out). */
export function planPage(input: PageInput): ScaffoldAttempt<PagePlan> {
  const target = pageTarget(input.path);
  if (!target.ok) return target;
  const slug = target.value.slug;
  const component = componentName(slug);
  const title = input.title?.trim() ?? humanTitle(slug.split("-").at(-1) ?? slug);
  const importT = input.libI18n
    ? 'import { t } from "../lib/i18n.tsx";'
    : 'import { t } from "@facilis.dev/core/i18n";';
  const imports = [importT];
  const keys: Record<string, string> = {
    ["pages." + slug + ".title"]: title,
    ["pages." + slug + ".description"]: title + " page. Replace this copy with the real one.",
  };
  if (input.nav) keys["nav." + slug] = title;
  const doc = [
    "/**",
    " * " + title + " (" + slug + "): scaffolded by the assistant from the project's own",
    " * primitives. Replace the body with the screen's real content.",
    " */",
  ];
  let body: string[];
  if (input.pagePrimitive && input.emptyState) {
    imports.push('import { EmptyState } from "../components/ui/empty-state.tsx";');
    imports.push('import { Page } from "../components/ui/page.tsx";');
    keys["pages." + slug + ".empty.title"] = "Nothing here yet.";
    keys["pages." + slug + ".empty.description"] = "This screen has no content to show yet.";
    body = [
      "  return (",
      '    <Page title={t("pages.' +
        slug +
        '.title")} description={t("pages.' +
        slug +
        '.description")}>',
      "      <EmptyState",
      '        title={t("pages.' + slug + '.empty.title")}',
      '        description={t("pages.' + slug + '.empty.description")}',
      "      />",
      "    </Page>",
      "  );",
    ];
  } else if (input.pagePrimitive) {
    imports.push('import { Page } from "../components/ui/page.tsx";');
    keys["pages." + slug + ".empty.title"] = "Nothing here yet.";
    body = [
      "  return (",
      '    <Page title={t("pages.' +
        slug +
        '.title")} description={t("pages.' +
        slug +
        '.description")}>',
      '      <p className="text-sm text-muted-foreground">{t("pages.' +
        slug +
        '.empty.title")}</p>',
      "    </Page>",
      "  );",
    ];
  } else {
    body = [
      "  return (",
      '    <section className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 py-10">',
      '      <header className="flex flex-col gap-1">',
      '        <h1 className="font-display text-2xl font-semibold tracking-tight">',
      '          {t("pages.' + slug + '.title")}',
      "        </h1>",
      '        <p className="text-sm text-muted-foreground">{t("pages.' +
        slug +
        '.description")}</p>',
      "      </header>",
      "    </section>",
      "  );",
    ];
  }
  const lines = [
    ...imports.toSorted((left, right) => left.localeCompare(right)),
    "",
    ...doc,
    "export function " + component + "() {",
    ...body,
    "}",
    "",
  ];
  return {
    ok: true,
    value: {
      slug,
      component,
      routePath: target.value.routePath,
      filePath: "src/pages/" + slug + ".tsx",
      content: lines.join("\n"),
      keys,
    },
  };
}
