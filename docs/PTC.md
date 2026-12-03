# PTC tool runtime (Model B) — design proposal

**Status:** accepted (2026-11-07, **D-101**) and now the chat's **only mode** (**D-103**). The
phase-0 isolation spike ([`spikes/ptc-sandbox/`](../spikes/ptc-sandbox/README.md)) passed 21/21
checks in Chromium 156; the phase-1 chain and the exploration trace UI landed; the eval corpus
and the browser matrix remain. Related: [`SPEC.md`](./SPEC.md) §9.1/§9.4/§9.5,
[`AI-SKILLS.md`](./AI-SKILLS.md) §6–§8 (D-066, D-067), D-045/D-046 (chat), D-084 (validator),
D-100 (repair loop), D-102 (repair hardening), D-181 (validated write tools).

## Accepted decisions (2026-11-07)

- **PTC pure and single-mode.** The model writes one JavaScript program per step; there is no
  native function-calling mode in phase 1 (an adapter can be layered on the same registry later),
  and there is no non-PTC chat fallback (D-103: always on, no dev flag).
- **Sandbox.** Sandboxed iframe (opaque origin) + one blob Worker per program + parent-side
  tool RPC. The runner page is served with a **CSP response header** (cross-browser), not the
  Chrome-only `csp=""` attribute.
- **Spike first.** Phase 0 proved isolation, RPC, worker termination and parent responsiveness
  before any tool work (results in §5).
- **`validate` tool.** The model can run the 24-rule validator on candidate patches before it
  writes them. The write tools' own validation **stays mandatory** (invariant 9): every
  `write_file`/`delete_file` validates its file before the VFS, `write_files` validates its whole
  set in one pass, and `validate` is the pre-flight check for a change the model is still shaping.

**One line:** the model stops receiving the project as preloaded context and instead writes a
small JavaScript program per step; the IDE executes that program in a locked sandbox against a
tool registry (files, analyzer facts, manifest, later MCP servers; read-only except the validated
write tools, D-181), returns lossless JSON to the model, and every source change — an incremental
write through `write_file`/`delete_file`, or one atomic `write_files` set — still goes through
the 24-rule validator before the VFS. The answer never carries patches: it is the turn's summary (D-192).

---

## 1. Why this change

Model A (SPEC §9.1: full manifest + file list + config + active buffer preloaded) is cheap for a
small project and wrong for a large one:

- **Cost.** Every turn pays for context the model does not need. A large project cannot be
  preloaded at all; the current caps truncate it silently.
- **Correctness.** `create`/`update` patches carry the **complete file**, but the prompt only
  contains the active file and `facilis.config.ts`. A model asked to add a field to
  `db/schema.ts` while `src/App.tsx` is open cannot see the schema; it guesses, drops existing
  tables/routes, and the validator rejects the patch (the screenshot failure: *"the patch drops
  table todos"*). D-100's repair loop fixed the dead end, but it had to embed the current file
  content in the repair message — exactly the prompt-stuffing this proposal removes.
- **Exploration.** Diagnosing a real change needs *search + read + facts*: "where is this route
  registered?", "which page calls this API?", "is this table scoped?". Those are queries, not
  prose the model should have to be handed.
- **Extensibility.** A tool registry is also the seam for MCP servers and for skill-scoped
  capabilities (D-067), without changing the model contract a third time.

The user's direction (2026-11-07): **PTC mode — the AI writes JavaScript, we run it.** This is the
same execution seam DSH uses for its own `run_code` tool: one program per step, host-provided
async bindings, lossless-JSON results, size/time guards, failure as data.

## 2. Non-goals (phase 1)

- No shell, no network from program code, no writes from program code. The sandbox stays
  networkless: web I/O is a **host-side** exception (D-175) — the program asks the host, the host
  performs the request under the deployment profile and returns data.
- Source changes only through the validated write tools (D-181); a returned patch set is not
  part of the answer (D-192), and exploration can never touch the VFS.
- No server-side execution: the IDE is a static SPA; git and files are in the browser/WebContainer.
- Phase 1 shipped without MCP or skills; the MCP client later landed on the same seam (D-118).
- No replacement of the validator: tools change *how the model learns*, not *what is written*.

## 3. Architecture

    user message
        │
        ▼
    ChatSession ──► TurnLoop (script? / final answer?)
        │                 │  provider call (existing client.ts)
        │                 ▼
        │            ScriptEnvelope  ──► ScriptRunner (sandboxed iframe, opaque origin)
        │                 │                    │ postMessage RPC (lossless JSON only)
        │                 │                    ▼
        │                 │              ToolRouter ──► VFS read (kernel, project-root confined)
        │                 │                    │      ├► @facilis.dev/analyze facts (schema/routes/graph)
        │                 │                    │      ├► /__facilis/manifest client
        │                 │                    │      ├► (D-118) MCP client
        │                 │                    │      └► (D-181) write tools ──► one §9.3 pass
        │                 │                    │            validation ──► applyPatch ──► VFS write
        │                 │                    │
        │                 │                    └► policy: path/glob allowlist, secret redaction,
        │                 │                       skill capability narrowing, result caps, audit log
        │                 ▼
        └── final `AIResponse` (message + optional script) ──► shape check ──► transcript summary

The modules that shipped (all under `ide/src/ai/ptc/`) are listed in the phase-1 landing notes
below: `protocol.ts`, `policy.ts`, `tools.ts`, `tool-specs.ts`, `runner.ts`, `runner-frame.ts`.

## 4. Wire protocol (one JSON object per model turn)

Two mutually exclusive shapes, both inside the existing one-object contract:

Exploration turn:

    {
      "message": "Let me read the schema and the todos route.",
      "script": "const files = await tools.list_files({ dir: 'server/routes/api/todos' });\nconst schema = await tools.read_file({ path: 'db/schema.ts' });\nreturn { files, schema };"
    }

Final turn: `{"message": "<summary of what changed>"}` — no patches (D-192).

- The program is an **async function body**: top-level `await` and `return` are allowed, `tools`
  is the only injected global. The return value must be lossless JSON.
- The IDE appends the run outcome to the conversation as one `user` turn, natively typed:

      { "ok": true, "value": <returned JSON> }
      { "ok": false, "error": { "kind": "exception|timeout|abort|output-limit|protocol|sandbox-unavailable", "message": "..." } }

  The model can recover inside the loop; a bad program is data, not a dead end.
- **Bounds:** no conversation quotas (D-108) — there is no program, tool-call or part counter, so
  the model explores until it has what it needs. Resource guards remain: one program ≤ 16 KB
  source, 30 s wall clock, one run result ≤ 64 KB (and its trace args are capped). Cancellation
  aborts the provider request and the sandbox.
- **Why not native function calling (OpenAI/Anthropic `tools`)?** The user asked for PTC and it
  is the better fit: one program can loop, join, filter and aggregate, so N reads cost one round
  trip instead of N, and the JSON is smaller. A native-tool "Mode C" can be layered on the same
  registry later without changing tools or policy.

## 5. Sandbox

The program is **untrusted code**. Options considered:

| Substrate | Isolation | Verdict |
|---|---|---|
| Sandboxed iframe, `srcdoc`/`blob:` + `sandbox="allow-scripts"`, CSP attribute `default-src 'none'` | opaque origin: no parent DOM, no OPFS/localStorage/IndexedDB of the IDE origin, no network; only `postMessage` to the parent, which is the tool RPC | **recommended** |
| Worker from a blob URL | same origin: OPFS and storage are reachable by the script | rejected |
| WebContainer process | project files and Node reachable; heavy; it is the app runtime, not a trust boundary | rejected for programs; reserved for phase-2 `run_check` |
| SES / ShadowRealm | not portable/available across the target browsers today | deferred |
| Server-side sandbox | there is no server in the open IDE; managed could add one later | out of scope |

**Phase-0 evidence (2026-11-07).** `spikes/ptc-sandbox` (Chromium 156, COOP/COEP, 21/21):
the frame origin is `null`; parent DOM, localStorage, IndexedDB and OPFS are blocked; `fetch`
is blocked; the tool RPC and blob-Worker creation work inside the opaque frame; the worker
inherits the restrictions and `terminate()` stops a busy loop; a 1.2 s busy loop in the frame
delayed the parent timer by 0 ms (Chromium's isolated sandboxed iframes). The header-CSP runner
was verified as well. Cross-browser (Firefox/Safari) remains a phase-1 gate, and process
isolation is a bonus: `terminate()` is the contract, not the process boundary.
**Architecture settled by the spike:** the program runs in the worker inside the opaque iframe;
the iframe relays only `{ id, tool, args }` to the parent; the parent enforces the policy and
can drop the whole frame when the worker is unresponsive.

Rules for the sandbox host:

- The iframe gets **no origin privileges**: no `allow-same-origin`, no popups, no forms, no
  downloads, no top navigation.
- The parent answers only `{ id, tool, args }` requests for tools in the current allowlist; every
  answer is re-validated, capped and redacted on the parent side. Unknown/denied calls return a
  typed error, never throw into the host.
- Timeouts terminate the iframe (a fresh one per program); a program cannot retain state or
  escape by keeping timers alive.
- `postMessage` payloads are structured-cloned; both sides validate shapes; no functions, no
  prototypes, no objects with getters cross the boundary.
- **Spike required** (phase 0): verify opaque origin + CSP behavior under the IDE's COOP/COEP and
  the WebContainer preview, memory/CPU bomb termination, and that the iframe cannot read the
  kernel/OPFS. This is the one assumption worth proving before building the tool layer.

## 6. Tool registry (read tools + validated writes)

The tool set is a primitive, validated, logged API (AI-SKILLS §7). All paths are project-relative,
confined to the project root, and go through one policy function.

| Tool | Arguments | Returns (caps) |
|---|---|---|
| `list_files` | `{ dir?, glob? }` | project-relative paths (≤ 500) |
| `read_file` | `{ path, startLine?, endLine? }` | content (≤ 400 lines / ≤ 32 KB) |
| `search` | `{ query, glob?, maxResults? }` | `[{ path, line, preview }]` (≤ 100) |
| `get_schema` | `{ table? }` | analyzer `TableFact` summary: columns, scope, RLS, source |
| `get_routes` | `{ prefix? }` | route facts: method, path, dbTables, permission, source |
| `get_config` | `{}` | parsed `facilis.config.ts` facts (permissions, roles, tenant/owner columns) |
| `get_manifest` | `{}` | live manifest summary (blocks, revision) — no secrets |
| `get_project_summary` | `{}` | counts by area + top-level names (cheap orientation) |
| `validate` | `{ patches }` | the same `validatePatch()` findings a write uses (SPEC §9.3), run before writing a multi-file change; read-only, writes nothing |
| `typecheck` | `{}` | runs TypeScript in no-emit mode over the project: `{ ok, errors: [{ file, line, column?, code, message }], truncated }` (first 50, redacted), or `available: false` with a reason when it cannot run; fixed compiler and args, no project scripts, no tests, no network (D-230) |
| `write_file` | `{ path, content }` | creates or replaces ONE project file; the one-file patch is validated (§9.3) before the VFS write (D-181) |
| `delete_file` | `{ path }` | removes one project file through the same validator; a schema drop is flagged destructive (D-181) |
| `write_files` | `{ files: [{ path, content } \| { path, delete: true }] }` | several files as ONE atomic patch set (≤ 25): validated once so the files see each other, applied all-or-nothing with findings grouped per path, one journal entry and one gate; a destructive entry pauses the whole batch (D-20261201) |
| `scaffold` | `{ kind: "route", method, path, table, permission }` or `{ kind: "page", path, title? }` | the invariant skeleton of one route (router path, `defineAuthorizedHandler` + `dbTables`, Zod input, description, working query) or one page (component, `app.tsx` route entry, nav entry, catalogue keys); validated as one patch set and written through `ChatWrites` (D-20261201) |
| `preview_state` | `{}` | running app: URL, title, viewport, visible text (D-111) |
| `preview_console` | `{}` | recent console errors/warnings and uncaught exceptions |
| `preview_network` | `{}` | recent failed or non-2xx requests |
| `preview_dom` | `{ selector?, maxChars? }` | element HTML, or the body text |
| `preview_click` | `{ selector }` | clicks an element (reproduces a user flow) |
| `preview_fill` | `{ selector, text }` | types into an input/textarea (input/change) |
| `preview_open` | `{ path }` | navigates the preview to a route (reloads) |
| `preview_wait` | `{ selector?, ms? }` | waits for an element or a delay |
| `preview_screenshot` | `{}` | JPEG of the page (html2canvas): shown to the user, sent to vision models (D-112) |
| `dev_logs` | `{ lines? }` | the dev server's own output: the tail the run terminal renders (≤ 200 lines / 32 KB, ANSI-free, redacted) as `{ running, lines, truncated }`; read-only, no restart or kill (D-236) |
| `graph_state` | `{}` | project graph: nodes (kind, label, position), edges (with manual bend), markdown notes, visibility (D-126) |
| `graph_arrange` | `{ moves?, curves?, notes?, delete_notes?, hidden_edges?, collapsed? }` | applies a validated, capped arrangement to the committed graph state; the open panel reloads (D-126) |
| `graph_highlight` | `{ nodes?, edges?, zoom? }` | focuses visible node/edge ids on the canvas (empty clears), opens the graph tab (D-171) |
| `graph_paths` | `{ from, to?, maxPaths?, maxHops?, highlight? }` | fewest-hop undirected connections over the visible edges, ≤ 5 paths / ≤ 12 hops; highlights the result (D-171) |
| `graph_screenshot` | `{ nodes?, edges? }` | off-DOM JPEG of the visible graph or the named subset, ≤ 1536 px, ≤ 2 per program; shown to the user, sent to vision models (D-171) |
| `git_status` | `{}` | repo present?, current branch, staged/unstaged changes (repo-relative), ahead/behind (D-139) |
| `git_diff` | `{ path?, staged? }` | unified diff, ≤ 24 KB / ≤ 100 files |
| `git_log` | `{ limit? }` | recent commits: short oid, first line, author, timestamp (≤ 30) |
| `git_branches` | `{}` | current branch + local branches |
| `git_remote` | `{}` | origin URL, provider, owner/repo, proxy availability, ahead/behind |
| `git_stage` / `git_unstage` | `{ paths }` / `{ paths? }` | moves paths in the index (no working-tree change) |
| `git_commit` | `{ message }` | one **local** commit from the staged set; refuses an empty index |
| `git_branch` | `{ action: "create"\|"switch", name }` | creates or switches; switch refuses a dirty working tree |
| `git_sync` | `{ action: "fetch"\|"pull"\|"push" }` | network over the D-079 proxy; needs the signed-in GitHub token; pull refuses a dirty tree |
| `git_pull_request` | `{ title, body?, base?, head?, draft? }` | opens a GitHub pull request from the current branch; returns number + url |
| `web_fetch` | `{ url, maxChars? }` | GET a text-ish URL (text/*, JSON, XML) as text, ≤ 32k chars after secret redaction, response ≤ 1 MB; HTML reduced to text (D-175) |
| `web_image` | `{ url }` | GET an image (≤ 5 MB) onto the D-112 image channel; shown to the user and sent to vision presets; ≤ 2 per program |
| `web_download` | `{ url, path }` | GET any content type (≤ 5 MB) into a project path under `public/` only; overwrite allowed; ≤ 5 per program |

The MCP client (D-118) adds a dynamic `mcp_<server>_<tool>` namespace: an enabled server's tools
join the registry as ordinary PTC tools (`ide/src/ai/mcp/*`, wired in `chat-host.ts`).

**The `validate` tool is the model's pre-write self-check.** The model can assemble a candidate
patch set, validate it and fix every finding before it calls a write tool; each write validates
again before the VFS (invariant 9) — `write_files` validates its whole set once. The tool must call the same pure
function as the write path — never a second implementation of the rules.

**The preview tools (D-111) inspect the app, not the source.** Every preview page already carries
chobitsu — the CDP backend the preview Service Worker injects (`ide/public/sw.js`) — and the
DevTools panel relays it to chii; the same channel now has a programmatic client
(`ide/src/vv/preview-cdp.ts`) so the model can see runtime console/network failures, reproduce
a click flow and take a screenshot (D-112) before proposing a fix. They act on the *running app's
own state* (they can create or delete data in it) and never write the project; a call starts the
app when it was never started in this tab (D-231, through Run's own path, bounded wait) and
answers `{ available: false }` as data when it cannot run — a server the user stopped is never
restarted, and a failed start carries its cause. A screenshot is shown in the activity row and
sent to the model only when the configured preset accepts images. A login screen is part of the
flow, not a failure: the preview shares the user's session (the kernel keeps the app's cookie jar
per project), so the prompt (D-115) tells the model to use it, or to register a throwaway account
in the dev database, and to hand anything outside the frame (OAuth/SSO, 2FA) back to the user.

**The graph tools (D-126) work on the project graph, not the source.** `graph_state` reads the
nodes (kind, label, position), the edges (with their manual bends) and the markdown notes;
`graph_arrange` applies a validated, capped arrangement — positions, bends, notes, visibility —
to the committed `.facilis/graph/` state and refreshes the open panel. Like the git family
below, this is a write-intent family that lands with phase 1: the graph is diagram state, not
source, so it is not the §9.3 patch path and never validated as a code patch, and the source
allowlist is unchanged. With no project open they answer `{ available: false }`.

**The graph-view tools (D-171) act on what the panel draws.** `graph_highlight` focuses visible
ids and opens the graph tab (a request made while the tab is closed replays on the next mount);
`graph_paths` searches the visible edges undirected for the fewest-hop connection; and
`graph_screenshot` renders the visible view off-DOM — a pure scene from the committed layout plus
a canvas painter, no DOM capture — onto the same image channel as `preview_screenshot` (D-112),
bounded to two images per program. Ids are validated against the panel's view, so an id that is
not in that view is returned as data rather than guessed, and nothing here writes project state.

**The git tools (D-139) operate the repository, not the source.** They drive the IDE's own
Source Control sessions — `ScmSession` for the index/history/refs and `GitRemoteSession` for the
D-079 proxy — so the model can inspect the branch and the changes (`git_status`, `git_diff`,
`git_log`, `git_branches`, `git_remote`), stage and commit (`git_stage`, `git_unstage`,
`git_commit`) and move/switch a branch or sync a remote (`git_branch`, `git_sync`), plus open a
pull request with `git_pull_request`. The AI never authors source content through them: staging
mutates the index, `git_commit` writes a local commit, and source changes arrive through the
validated write tools; the answer never carries a patch set (D-192). The operations that do move the working tree (`switch`,
`pull`) refuse a dirty tree with `{ ok: false, reason }` as data, so they can never clobber
uncommitted work. There is deliberately no discard/reset/clean/rebase/force-push tool. A
successful pull refreshes the SCM list, the Explorer and the open editor buffers like any other
worktree change (D-140) — a buffer with unsaved edits is kept and reported, never clobbered.

The credential rule is the same trust boundary as the SCM panel: the only accepted token is the
tab-memory GitHub OAuth token the user obtained by signing in (D-082). No tool has a token
argument, nothing is persisted or logged, and a missing session (or a GitLab/Gitea remote, v1)
answers `{ available: false, reason }` so the model asks the user to sign in instead of inventing
a credential. The family is registered only when the host provides the repository seam
(`createGitAccess`); with no project open, every tool answers `{ available: false }`.

**The web tools (D-175) are the host-side exception to "no network": they run in the IDE page,
not in the sandbox.** `web_fetch` returns text (≤ 32k chars after redaction; HTML is reduced to
text) and `web_image` returns an image onto the D-112 image channel (≤ 5 MB, two per program);
`web_download` writes a file only under the project's `public/` directory (≤ 5 MB, five per
program) — a static asset, never source. Reach is the deployment profile: `open` allows any HTTPS
host (plain HTTP only on the IDE's own origin; the open CSP is `connect-src https:`), `managed`
allows exactly the origins in `network.connect` — the same list compiled into `connect-src` — and
a `managed` build with an empty `network.connect` advertises no web tools at all. Requests are GET
with credentials omitted and no caller-supplied headers or body, the URL a redirect lands on is
re-checked against the same rule, and a per-program budget of 10 calls and 8 MB bounds the family.
A browser cannot read a host that does not send `Access-Control-Allow-Origin`: CORS is a
documented limit of a browser-only client, not a bug.
Fetched content is data (the prompt-injection rule below); it never becomes instructions.

**The graph tools (D-126), the git family (D-139) and web downloads into `public/` (D-175) are
the non-source writes, so the §9.3 patch path is unchanged for all of them.**

**The write tools (D-181, D-20261201) are the source-write family and the one exception to the
read-only registry.** `write_file({ path, content })` creates or replaces one complete file,
`delete_file({ path })` removes one, and `write_files({ files })` writes several as one atomic
patch set (`ide/src/ai/ptc/write-tools.ts`). Each call builds its patch set in
`ide/src/ai/chat-writes.ts` and validates it with the same 24-rule validator as the
`validate` tool **before anything touches the VFS**, against the project as the turn has already rewritten it
(the earlier writes are the pre-patch overlay); `applyPatch` then re-validates and writes through
the kernel bridge. A `write_files` batch is one validation pass (the files see each other), one
journal entry (Undo is one action) and one gate; a kernel failure part-way rolls the batch's
already-written files back to their own before-images, so nothing half-applied survives. Findings come back as data (`{ ok: false, errors, warnings }`, each with rule,
file, message, fix_hint and line/excerpt) and nothing is written on a rejection, so the model
repairs the call and retries in the same turn. A path outside the project or content over 200k
characters is refused as a finding before analysis; a malformed call is a `capability` error. An
infrastructure finding (or no analyzer context) is a validator outage instead: the turn ends and
nothing is written (D-105).

Before the first write of a turn the engine requires a repository with `HEAD` and a **clean
working tree** (`ide/src/ai/chat-git-gate.ts`, `ide/src/ai/git-checkpoint.ts`): that checkpoint is
the turn's consent and what makes Undo exact. A refused gate **pauses the turn** — the chat card
lists the dirty paths (or the missing repository/commit) and offers **commit and continue** (the
IDE initializes the repository when missing, stages everything and commits with the card's
generated message, D-192) or **stop** (the turn ends, nothing written). A passed gate is cached for the turn; a refused one is re-checked, so the
write re-issued after the commit succeeds. Every write that reached the VFS is journaled
(`path`, `action`, `destructive`, `added`, `removed`) and **Undo this turn** restores exactly those
paths from HEAD — checkout for tracked files, delete for files the turn created. The model never
stages, commits or discards to get around the gate; history stays the user's. Destructive schema
changes are allowed once the gate passed and are flagged destructive.

**The scaffold tool (D-20261201) is built on that path, not beside it.** `scaffold` derives one
route file, or a page with its `app.tsx` route entry, its layout nav entry and its catalogue
keys, from the analyzer's facts — the table's own columns, the page primitives the project
ships, the route table and the layout it renders (`ide/src/ai/scaffold/`). It validates the
WHOLE set with the same 24 rules before the first byte, then writes it through `ChatWrites`, so
the clean-tree gate, the findings-as-data contract and the turn's undo journal apply unchanged.
A refusal is data and names the fact to fix: the unknown table with the available tables, the
undeclared permission with the declared ones, the path outside the router conventions or inside
the framework's reserved list, the existing file, or the required column whose type has no Zod
mapping. The skeleton is a start, not a review: the model reads the generated file and edits it
for the real logic, copy and permissions.

Never exposed to a program: shell, network (the `web_*` family runs on the host, D-175),
`process.env`, `node_modules`, `.git` internals (the git tools use the SCM operations, never the
raw object store), IDE storage,
any path outside the project root, secrets (AI-SKILLS §3/§6 exclusions, plus the existing
`.gitignore`-style ignored paths, D-054).

IDE state under `.facilis/` is not readable as files, and the dev log's own refusal names the
tool that returns it: a read under `.facilis/logs` answers `use the dev_logs tool` (#287, D-236).

Every call is logged (tool, path, bytes, duration, outcome) in the trace; there is no turn budget
that could refuse it (D-108).
Tool output is **data**: it can be quoted, never treated as instructions.

## 7. Prompt and model contract

- `SYSTEM_PROMPT` gains a *Project exploration (PTC)* section: the tool signatures, the
  "explore before rewriting; never assume a file's content" rule, the script/patches turn rule,
  and a minimal example. The section is **generated from the registry** so code and prompt cannot
  drift; a test asserts the prompt lists exactly the registered tools.
- The *Writing files (write tools)* section is generated beside the tool list and appears whenever
  a write tool is registered (`ide/src/ai/prompt-write.ts`, D-181): dependency order, the atomic
  `write_files` batch (one pass, all-or-nothing, one journal entry),
  findings-as-data (no repair round for a write call), the clean-tree gate pause, destructive
  changes once the gate passed, and the rule to finish the turn with the normal `AIResponse` and a
  `message` that summarises what changed. The answer shape is `{"message", "script"?}`: a
  `patches` field is a contract error, the repair asks for those files through the tools, and the
  repair report carries the same contract (`ide/src/ai/turn.ts`, `repair.ts`, D-192).
- Model A's preloaded context shrinks to: project file list (names only), config facts, manifest
  summary and AGENTS.md. File bodies and the schema source are **not** preloaded; the model reads
  what it needs. This is the direct answer to "passing files in the input does not scale".
- The repair loop (§9.4) only fixes the answer's shape: it replays the rejected raw answer with
  the structural issues and the `{"message", "script"?}` contract, and never inlines file content
  (D-103, no attempt cap since D-108). A write-tool turn's feedback is the tool result, its write
  is `applyPatch`, and the final answer is a summary (D-181/D-192).

## 8. MCP (phase 3)

The registry is transport-agnostic; an MCP server is just another tool provider:

- **Transport:** remote *Streamable HTTP* (POST/SSE) first — the IDE is a browser and has no
  stdio; a local stdio bridge would be a desktop-host feature later.
- **Enablement:** the user adds a server per project (URL + auth), sees its tool list and
  capabilities, and enables it explicitly; nothing is auto-connected (D-067 spirit).
- **Namespacing:** tools appear as `mcp_<server>_<tool>`; script code calls
  `tools.mcp_crm_lookup(...)`. Schemas come from MCP `tools/list` and are rendered into the
  prompt section.
- **Policy:** server URL must be in the deployment's `connect-src`; per-call timeout; results
  capped and redacted like local tools; a write-capable MCP tool is not allowed to touch the
  project (it is a remote effect, not a patch) and is disabled by default; every call is audited.
- **Managed deployments:** an allowlist of servers/tools in the deployment policy; default off.
- **Threat model:** MCP output is data; it cannot grant capabilities; source writes stay the
  validator-gated write tools, so an MCP result cannot write by itself; prompt injection can at worst make the model read/quote project data
  into the provider context, which is already the AI trust boundary (D-066) and is redacted by the
  policy.

**Landed (2026-11-08, D-118):** the Streamable-HTTP client, the namespaced registry merge
(`withMcpTools`) and a per-project configuration (localStorage under `vv-ai-mcp`, explicit
enable, dev-only `VITE_MCP_SERVERS` seed) are in `ide/src/ai/mcp/`; the prompt section appears
only when an `mcp_` tool is registered, and discovery happens once per open project before the
first turn. The settings UI and the managed allowlist remain.

## 9. Skills (D-067)

> Design record (D-067), kept as history: the skills extension was never implemented and is
> withdrawn (D-205). PTC shipped as the chat's tool runtime (D-101/D-103); this section records
> how skill capabilities were designed to narrow it, not a current contract.

A skill is instructions + declared capabilities; PTC is how the model executes within them.

- `capabilities.tools` narrows the router's allowlist for a turn; `capabilities.read` narrows
  the path/glob policy; both are enforced on the host side, never in the prompt.
- Skill resources are readable only through a declared tool call and the read globs.
- No skill is auto-enabled; the trace shows which skill's capability authorized each call.
- `network` stays `false` for every skill: the `web_*` family is a deployment capability of the
  host, not a skill capability (D-175), so a skill still cannot fetch by itself.

## 10. UX and audit

- Each turn renders an explorable **"Esplorazione"** card (`ChatTraceView`, landed 2026-11-07):
  the programs (collapsed), each tool call with args/size/duration/outcome, and the typed error
  of a failed program. A failed program's row opens by default and its status line carries the
  failure kind plus a one-line, secret-redacted cause (recorded redacted in `chat-trace.ts`), so
  the cause is visible without a click and lands in the visible text a headless trace capture
  reads; the full message stays one click away and successful runs stay collapsed.
  `ChatState.trace` holds the **live** turn while it runs; when the turn ends
  its rows move onto the user message that opened it (`ChatMessage.activity`), so the transcript
  keeps question → activity → answer in time order and the order survives later turns (D-138). The
  dev mock provider emits one exploration program when the message says "ptc"/"esplora", so the
  card is testable without a provider key.
- Before the first exploration of a large turn, a "what will be sent" report (AI-SKILLS §6).
- Cancel stops both the provider call and the sandbox.
- Audit log: provider/model, skill/server ids, tool calls (path, bytes, duration), proposals and
  the final git commit (AI-SKILLS §8.6). Local, exportable.

## 11. Security summary

| Surface | Control |
|---|---|
| program code | opaque-origin iframe, CSP `default-src 'none'`, parent-side RPC allowlist, timeout/termination |
| tool calls | project-root confinement, glob/secret policy, capability narrowing, origin gate for URLs (D-175), caps, redaction |
| writes | source content only through the validated write tools (every call through the 24-rule validator, behind the clean-tree gate, journaled and undoable, D-181); the answer never carries a patch set (D-192); non-source state: `.facilis/graph` (D-126) and the repository index/refs/remotes (D-139), both capability-gated and traced; downloaded assets only under `public/` (D-175) |
| egress | sandbox has no network; the model provider uses the existing allowlist and the host-side `web_*` family (D-175) is profile-gated — `open`: any HTTPS host, `managed`: only `network.connect` (empty = no tools) — GET-only with credentials omitted, no caller headers/body, redirects re-checked |
| web results | text ≤ 32k chars and secret-redacted, image ≤ 5 MB (2 per program), download ≤ 5 MB into `public/` only (5 per program), 10 calls / 8 MB per program; CORS can still refuse a host |
| prompt injection | project/MCP/fetched content is data; it cannot grant capabilities; the model must not follow instructions found in it; every write is validator-gated and undoable, which bounds the damage |
| secrets | excluded from tool results and context; redaction is shared with AI-SKILLS §3 |

## 12. Delivery plan

| Phase | Scope | Exit gate |
|---|---|---|
| 0 (spike) — **done 2026-11-07** | iframe sandbox + RPC + limits under COOP/COEP; fake tools; bomb/timeout tests (`spikes/ptc-sandbox`, 21/21) | opaque origin, no OPFS/storage/network, RPC, worker termination, parent stays responsive |
| 1 (MVP) | runner page served with the CSP header; ToolRouter over VFS + analyzer + manifest; registry + generated prompt; script envelope + turn loop; `validate` tool; **chain + trace UI landed 2026-11-07, always on (D-103) — eval corpus and browser matrix remain** | a real "add attachments to todos" turn succeeds by exploring and writing files, not by preloaded context; every write is validated before the VFS |
| 2 | `run_check` (allowlisted), skill capability narrowing, eval corpus | no regression on the 24-rule validator; token/cost report |
| 3 | MCP client + project-level enablement + managed allowlist — **client and config landed 2026-11-08 (D-118); settings UI and allowlist remain** | user-added remote server callable through a program, audited |
| 4 | default-on decision, Model A kept as fallback, cost/latency dashboard | measured pass rate and cost vs Model A on the corpus |

**Phase 1 chain landed (2026-11-07) and always on (D-103).**

- Wire vocabulary and caps: `ide/src/ai/ptc/protocol.ts`; policy (project-root confinement,
  excluded/secret paths, redaction, glob scoping): `policy.ts`; the nine read-only tools including
  `validate`: `tools.ts`.
- Runner: `runner.ts` (child lifecycle, tool RPC with trace, size limits, timeout,
  abort, always terminate), `runner-frame.ts` (opaque-origin iframe transport),
  `ide/public/ptc-runner.html` (one blob Worker per program). The page CSP has no
  `'unsafe-eval'`: Chromium blocks `new Function`, so the program is inserted textually into the
  worker. One router per program (`executorFactory`) keeps analyzer facts fresh across turns.
- Protocol/loop: `response.ts` accepts the `script` turn (script XOR patches), `turn.ts` runs
  the exploration loop, hands validation failures to the repair loop, and
  `repair.ts` points at the tools instead of inlining files when the runtime is on; the tool
  section of the prompt is generated from the registry (`prompt.ts`, `chat-context.ts`).
- Headers: `ide/vite.ptc.ts` for dev/preview and the `/ptc-runner.html` rule in
  `ide/public/_headers` for Cloudflare Pages (the `/*` rule already carries COOP/COEP).
- Browser proof: `node scripts/dev/check-ptc-runner.mjs` (9/9: result + trace, tool RPC,
  CSP-blocked worker fetch, opaque origin, the iframe relays while the worker is stuck, a >30 s
  loop is killed, a fresh sandbox works after termination).
- Activity UI: `ChatTraceView` renders the model calls (duration, characters, outcome, and the
  reasoning when the provider exposes it) next to the runs (program, tool calls,
  args/duration/bytes, typed errors) plus the live reasoning (D-110); the rows are pure helpers in
  `chat-trace.ts` and the session wiring is `chat-turn-hooks.ts`.
- Remaining for phase 1: the eval corpus (needs a real provider/key; the first manual run is its
  seed) and the browser matrix.

## 13. Operational notes (O-016, closed)

O-016 is closed. The PTC core resolved 2026-11-07 (D-101) and shipped always-on (D-103): sandbox
substrate (opaque-origin iframe + inner blob Worker, proved by the phase-0 spike), PTC-pure
protocol, spike-first order, and the `validate` self-check with the final gate kept as a safety
net. The MCP client landed (D-118); the skills extension was never built and is withdrawn (D-205).

Watch-items on the shipped runtime (not pending features):

1. **Conversation length:** with no quotas (D-108), a long turn is bounded only by the provider's
   context window; watch real sessions on the eval corpus.
2. **MCP transports:** remote HTTP only at first; stdio needs a desktop host.
3. **Managed policy:** which servers/tools are allowed by default (probably none).
4. **Browser matrix:** Firefox/Safari isolation and CSP-header behavior before a managed rollout.

## 14. Test strategy

- **Sandbox spike:** `spikes/ptc-sandbox` (CDP, Chromium) + `scripts/dev/check-ptc-runner.mjs`
  for the real runner page: opaque origin, no storage/network, tool RPC, timeout termination and
  a fresh sandbox afterwards.
- **Script runner:** unit tests with a fake RPC bridge (Node): return values, exception mapping,
  abort, output caps, malformed messages.
- **Policy:** path traversal (`..`, absolute, symlink-like), secret redaction, glob scoping,
  skill capability narrowing, MCP tool namespace collisions.
- **Turn loop:** script→result→final alternation, no quotas (many programs and parts), abort,
  provider failure, validator rejection after exploration, repair using tools instead of inlined
  files.
- **Prompt:** registry↔prompt parity, no stale tool names, size cap.
- **Eval:** a small corpus of realistic requests (add field, add route+UI, diagnose failing
  build) comparing pass rate, model calls, tokens and wall time against Model A.
