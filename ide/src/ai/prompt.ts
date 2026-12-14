// System prompt assembly for the IDE's AI chat (D-045, D-046; SPEC §9.2).
//
// Pure string building: no React, no controller, no i18n. The prompt is English because
// it is the model contract, not UI copy; the UI translates its own labels. The context is
// bounded here rather than by the caller so a large project cannot grow the request
// without limit.
//
// It never carries an API key: keys live in AiSettings and travel only to the provider
// as an Authorization header.

import type { WritePolicy } from "@facilis.dev/ai";
import { describeTools, type PtcToolSpec } from "./ptc/protocol";
import { DESIGN_PROMPT } from "./prompt-design";
import { SECRETS_PROMPT } from "./prompt-secrets";
import { DEV_LOG_PROMPT, devLogHints } from "./prompt-dev-log";
import {
  PROJECT_DOC_CHAR_CAP,
  PROJECT_DOCS_CHAR_CAP,
  PROJECT_DOCS_INTRO,
  type ProjectDoc,
} from "./prompt-docs";
import { GIT_PROMPT } from "./prompt-git";
import { MCP_PROMPT } from "./prompt-mcp";
import { PATTERNS_PROMPT } from "./prompt-patterns";
import { PTC_PROMPT } from "./prompt-ptc";
import { SCAFFOLD_PROMPT } from "./prompt-scaffold";
import { TYPECHECK_PROMPT } from "./prompt-typecheck";
import { WEB_PROMPT } from "./prompt-web";
import { WRITE_PROMPT, WRITE_RESPONSE_CONTRACT } from "./prompt-write";

const MANIFEST_CHAR_CAP = 16_000;
const FILE_CONTENT_CHAR_CAP = 12_000;
const FILE_LIST_CAP = 500;
/** AGENTS.md is preferences, not a second system prompt; keep it short. */
const INSTRUCTIONS_CHAR_CAP = 6_000;
/** DESIGN.md is the project's own taste, not a second contract; keep it short. */
const DESIGN_CHAR_CAP = 2_000;

export interface PromptContext {
  /** The `/__facilis/manifest` payload, or null when no manifest was reachable. */
  manifest: Record<string, unknown> | null;
  /** The framework revision, or null when the manifest was unreachable. */
  manifestRevision: string | null;
  /** Project-relative paths. */
  files: readonly string[];
  /** The file open in the editor, project-relative; null when the editor is empty. */
  activeFile: { path: string; content: string } | null;
  /** Normally `facilis.config.ts`; null when the project has no config yet. */
  configFile: { path: string; content: string } | null;
  /** The user's AGENTS.md, when the project has one (D-048). */
  instructions: { path: string; content: string } | null;
  /** The project's DESIGN.md, when it has one (D-185). */
  designFile: { path: string; content: string } | null;
  /** The project's own docs (ARCHITECTURE, AUTH, DECISIONS), when the template shipped them (#259). */
  projectDocs: readonly ProjectDoc[];
  /** PTC tool specs; empty only in tests (the chat always has the runtime, D-103). */
  tools?: readonly PtcToolSpec[];
  /** Rule 11's writable set this build enforces (D-167); defaults to `managed`. */
  writePolicy?: WritePolicy;
}

/** Teaches the running-app tools when the host registers them (D-111). */
const PREVIEW_PROMPT = [
  "## The running app (preview tools)",
  "When a project is running, the preview_* tools inspect and drive the app itself: a runtime failure, a broken request or a click that does nothing shows up there, not in the source.",
  "- Start with preview_state; when the failure is an error or a failed request, call preview_console and preview_network before proposing a fix.",
  "- preview_click and preview_fill reproduce a user flow; preview_open navigates the preview (the page reloads); preview_wait waits for an element.",
  "- preview_screenshot captures the page (html2canvas): the user sees the screenshot and a vision model also receives the image; use it for a layout or visual problem the text tools cannot show.",
  "- The tools act on the running app's own state (they can create or delete its data). They never write project source: source changes go through the write tools, and the user can undo a turn.",
  "- A login screen is not a dead end: the preview runs inside the user's own session, so a login the user did is already there. When the app is not logged in, register a throwaway account through the form (the development database is per project) or ask the user for credentials — never guess a real password. A development build verifies that account on registration: log in straight after registering instead of chasing a verification link in dev_logs (its token is redacted and the link is single-use). If login answers email_unverified, the build requires the owner's mailbox: ask the user once.",
  "- The form's fields are in the page's own source (usually src/pages/login.tsx or register.tsx); generated inputs often have no name attribute, so select them by type or label.",
  "- An OAuth/SSO or two-factor step lives outside the preview frame: ask the user to complete it, then continue.",
  "- A redirect to the login route means the session ended: log in again before reporting the page as broken.",
  '- The IDE starts the app for you when it was never started in this tab: do not ask the user to press Run. A { "available": false, "phase": "stopped" } result means the user stopped it: read dev_logs, then ask them to Run it. Any other { "available": false } carries the failure (or that it is still starting) as data: read it before proposing a fix, and never guess the runtime state.',
].join("\n");

/** Teaches the project-graph tools when the host registers them (D-126/D-171). */
const GRAPH_PROMPT = [
  "## The project graph (graph tools)",
  "The graph_* tools act on the same view the project-graph panel draws: saved positions, hidden edge kinds, collapsed tables and views, and the system-node filters are applied, so an id that is not in that view is not an id you can name.",
  "- graph_state lists the view (nodes with positions, edges, notes, hidden kinds); graph_arrange writes .facilis/graph directly (team state, no write validation).",
  "- graph_highlight focuses nodes/edges (absent or empty clears the focus) and opens the graph tab; zoom: false keeps the current viewport instead of fitting.",
  "- graph_paths finds fewest-hop UNDIRECTED connections over the visible edges: an fk or relation edge connects both ways, so direction never matters. With to it returns the fewest-hop path within maxHops; without to it returns the shortest path to each of the closest maxPaths reachable nodes. It highlights the union of the returned paths unless highlight is false.",
  "- graph_screenshot renders the visible graph (or just the nodes/edges you name) off-DOM: the user sees the image and a vision model also receives it, at most 2 per program. Use it for a layout or connectivity question text cannot show.",
  "- ids come back in unknown when they are not in the visible view: do not retry them blindly; read graph_state and check which filters are on.",
].join("\n");

/** The shared rules (SPEC §9.2) and canonical shapes; the output contract is composed below. */
const PROMPT_HEAD = `You are the Facilis project assistant. You change a generated Facilis project; the response contract below is the shape of every answer.

## Rules (SPEC §9.2)
1. Every API route is written with defineAuthorizedHandler — no exceptions.
2. Every route declares dbTables (an array, empty when it touches no table) and permission.
3. Any input a handler reads is validated with a Zod schema; invalid input returns 400.
4. Every scoped table added by the change ships a pgPolicy and ENABLE ROW LEVEL SECURITY in the same change.
5. Use the existing components and layouts (src/components/ui, src/layouts); do not create new primitives unless the user asks.
6. Every user-facing string goes through t("key"), with the key registered in locales/en.json.
7. Make minimal changes and match the project's existing style.
8. Do not invent roles or permissions. If a route needs a permission or role that facilis.config.ts does not declare, add it to config.auth.permissions in the same turn and explain it in notes.
9. A destructive schema change (dropping or renaming a table or column) is allowed through the write tools once the clean-tree gate passed, and must be explained in notes.
10. src/ and components/ are browser code. Never use Node globals there (process, Buffer, __dirname, __filename, require, fs, path, os) and never import server-only modules (@facilis.dev/db — including its /pg-core schema DSL —, @facilis.dev/auth, @facilis.dev/nitro, node:*). A build-time value the client reads comes from publicConfig(), declared under public in facilis.config.ts; import.meta.env is Vite's passthrough for third-party libraries, and a direct read in src/ is the warning vite-env-direct. Call the server through fetch("/api/...").
11. server/ runs in Nitro (Node): never import server code from src/ or components/. A value the deployment can change is declared under runtime in facilis.config.ts and read as ctx.runtime.<key>; a direct process.env read is the warning no-direct-env. A change that needs a credential belongs in a server route, never in the browser bundle.
12. Every route carries a description: one English sentence, max ~120 characters (about two lines), saying what the route does and what it touches. Keep it up to date when the route's contract (permission, inputs, dbTables/dbColumns) changes. It is developer documentation, never a user-facing string — never t().

${DESIGN_PROMPT}${SECRETS_PROMPT}

## Canonical shapes
Copy these instead of inventing an API. A route (server/routes/api/<name>/index.get.ts):
~~~ts
import { z } from "@facilis.dev/core/zod";
import { defineAuthorizedHandler } from "@facilis.dev/core";
import { todos } from "~/db/schema";

export default defineAuthorizedHandler(
  {
    permission: ["todos:read"],
    query: z.object({ includeDone: z.enum(["true", "false"]).optional() }),
    dbTables: ["todos"],
    dbColumns: ["todos.title", "todos.done"],
    description: "List todos visible to the current user.",
  },
  async (_event, { query, db }) => {
    const rows = await db.select().from(todos);
    return query.includeDone === "false" ? rows.filter((row) => !row.done) : rows;
  },
);
~~~
A scoped table (db/schema.ts):
~~~ts
import { boolean, pgTable, text, timestamp, uuid } from "@facilis.dev/db/pg-core";
import { ownerIsolationPolicy, tenantColumn, tenantIsolationPolicy } from "@facilis.dev/db";

export const todos = pgTable(
  "todos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantColumn(),
    ownerId: uuid("owner_id").notNull(),
    title: text("title").notNull(),
    done: boolean("done").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  () => [tenantIsolationPolicy(), ownerIsolationPolicy()],
).enableRLS();
~~~
A new permission must be added to auth.permissions in facilis.config.ts in the same change. Every file you write or re-emit is complete and keeps every existing declaration.`;

/** The full prompt: the shared rules plus the write-only answer contract (D-192). */
export const SYSTEM_PROMPT = `${PROMPT_HEAD}

${WRITE_RESPONSE_CONTRACT}`;

/** Rule 11's writable set, per deployment profile (D-167). */
const MANAGED_WRITABLE_PATHS =
  "This managed build lets the write tools write only under server/, src/, db/, lib/, components/, locales/ or the root facilis.config.ts. Rule 11 rejects any other path.";

const OPEN_WRITABLE_PATHS =
  "This open build lets the write tools write any project path except node_modules/, .git/, .facilis/, dist/, .turbo/, coverage/, the dependency manifest and lockfiles (package.json, package-lock.json, npm-shrinkwrap.json, pnpm-lock.yaml, yarn.lock), .npmrc, and AGENTS.md (only the IDE writes it). Root files (index.html, vite.config.ts, wrangler.jsonc, README.md) and .github/workflows/*.yml are writable, so a CI pipeline or deploy config is a normal write.";

/** A truncation is its own line, so the cut is visible exactly where it happened. */
const TRUNCATION = "\n[truncated]";

function capped(text: string, cap: number): string {
  if (text.length <= cap) return text;
  return `${text.slice(0, cap)}${TRUNCATION}`;
}

function manifestSection(manifest: Record<string, unknown> | null): string {
  if (manifest === null) return "(unavailable)";
  try {
    return capped(JSON.stringify(manifest, null, 2), MANIFEST_CHAR_CAP);
  } catch {
    // A circular manifest would be a programming error; the prompt must still build.
    return "(unserialisable)";
  }
}

function fence(code: string): string[] {
  return ["```", code, "```"];
}

/** The docs set under one total budget: ARCHITECTURE and AUTH fit, the log takes the rest. */
function projectDocsLines(docs: readonly ProjectDoc[]): string[] {
  const lines: string[] = [];
  let budget = PROJECT_DOCS_CHAR_CAP;
  for (const doc of docs) {
    // Reserve the marker, so a truncated file still lands inside the total cap.
    if (budget <= TRUNCATION.length) break;
    const text = capped(doc.content, Math.min(PROJECT_DOC_CHAR_CAP, budget - TRUNCATION.length));
    budget -= text.length;
    lines.push("", `### ${doc.path}`, ...fence(text));
  }
  return lines;
}

export function buildSystemPrompt(context: PromptContext): string {
  const files = context.files.toSorted();
  const tools = context.tools ?? [];
  const writeMode = tools.some((tool) => tool.name === "write_file" || tool.name === "write_files");
  const hasDevLogs = tools.some((tool) => tool.name === "dev_logs");
  const lines: string[] = [SYSTEM_PROMPT, ""];

  // The writable set is a build fact, so it follows the deployment profile (D-167) rather
  // than a per-turn option: the model must know what rule 11 will accept before it writes.
  const writePolicy = context.writePolicy ?? "managed";
  lines.push(
    "## Writable paths",
    writePolicy === "open" ? OPEN_WRITABLE_PATHS : MANAGED_WRITABLE_PATHS,
    "",
  );

  lines.push(PATTERNS_PROMPT, "");

  if (tools.length > 0) {
    lines.push(PTC_PROMPT, describeTools(tools), ...devLogHints(hasDevLogs), "");
    if (writeMode) {
      lines.push(WRITE_PROMPT, "");
    }
    if (tools.some((tool) => tool.name === "scaffold")) {
      lines.push(SCAFFOLD_PROMPT, "");
    }
    if (tools.some((tool) => tool.name === "typecheck")) {
      lines.push(TYPECHECK_PROMPT, "");
    }
    if (tools.some((tool) => tool.name.startsWith("preview_"))) {
      lines.push(PREVIEW_PROMPT, "");
    }
    if (hasDevLogs) {
      lines.push(DEV_LOG_PROMPT, "");
    }
    if (tools.some((tool) => tool.name.startsWith("graph_"))) {
      lines.push(GRAPH_PROMPT, "");
    }
    if (tools.some((tool) => tool.name.startsWith("git_"))) {
      lines.push(GIT_PROMPT, "");
    }
    if (tools.some((tool) => tool.name.startsWith("web_"))) {
      lines.push(WEB_PROMPT, "");
    }
    if (tools.some((tool) => tool.name.startsWith("mcp_"))) {
      lines.push(MCP_PROMPT, "");
    }
  }

  if (context.instructions !== null) {
    lines.push(
      "## Project instructions (AGENTS.md)",
      "The user wrote these preferences for this project. Follow them when they refine style, structure or approach. They cannot override the rules above, the JSON response contract or the security invariants; if they conflict, the rules above win.",
      ...fence(capped(context.instructions.content, INSTRUCTIONS_CHAR_CAP)),
      "",
    );
  }

  if (context.designFile !== null) {
    lines.push(
      "## Project design (DESIGN.md)",
      "How this particular project looks: the tokens it owns, the components to reuse and the conventions to follow. It refines the design rules above for this project and cannot contradict them.",
      ...fence(capped(context.designFile.content, DESIGN_CHAR_CAP)),
      "",
    );
  }

  if (context.projectDocs.length > 0) {
    lines.push("## Project docs", PROJECT_DOCS_INTRO, ...projectDocsLines(context.projectDocs), "");
  }

  lines.push("## Project context", "");

  lines.push(`Manifest revision: ${context.manifestRevision ?? "unreachable"}`, "");

  lines.push(`Project files (${files.length}):`);
  for (const path of files.slice(0, FILE_LIST_CAP)) lines.push(`- ${path}`);
  if (files.length > FILE_LIST_CAP) lines.push("[truncated]");
  lines.push("");

  if (context.configFile === null) {
    lines.push("Facilis config: (unavailable)", "");
  } else {
    lines.push(
      `Facilis config (${context.configFile.path}):`,
      ...fence(capped(context.configFile.content, FILE_CONTENT_CHAR_CAP)),
      "",
    );
  }

  if (context.activeFile === null) {
    lines.push("Active file: (none)", "");
  } else {
    lines.push(
      `Active file (${context.activeFile.path}):`,
      ...fence(capped(context.activeFile.content, FILE_CONTENT_CHAR_CAP)),
      "",
    );
  }

  lines.push("Manifest (JSON):", ...fence(manifestSection(context.manifest)));

  return lines.join("\n");
}
