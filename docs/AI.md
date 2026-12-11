# AI trust boundary

**Status:** accepted and implemented (2026-11-11): the provider/gateway policy, the "AI off by
default in managed" behaviour, the 24-rule blocking validator (D-084/D-162), the PTC tool runtime —
the chat's only mode (D-101/D-103) — and the MCP client on the same seam (D-118,
`ide/src/ai/mcp/*`, wired in `chat-host.ts`) all landed. The skills design was never built and is
withdrawn (D-205); the `skills` deployment field stays accepted but inert.
Decisions: D-066 (AI security boundary).
Related: [MANAGED-DEPLOYMENT.md](./MANAGED-DEPLOYMENT.md), [APP-UPDATES.md](./APP-UPDATES.md),
SPEC §8 and §9, D-045, D-046, D-047, D-048.

The AI is the feature with the largest blast radius in the IDE: it reads project content,
calls a remote provider, and proposes writes. The browser sandbox protects the machine, not
the IDE's data - it does not stop a generated app from reading the AI key from the IDE origin,
and it does not decide what leaves the browser. This document fixes the trust boundary for the
AI (D-066).

Non-goals: new provider integrations, a server-side AI proxy (L3 is out of scope, D-063).

## 1. Trust hierarchy

| Source | Status | Can instruct? | Can grant a capability? |
|---|---|---|---|
| IDE system prompt (shipped in the build) | trusted | yes | **yes, only here** |
| the user's explicit action (the clean-tree commit) | trusted | yes | **yes (consent)** |
| project instructions (`AGENTS.md`) | user content, subordinate | yes, within IDE rules | no |
| project files, README, comments | data | no | no |
| the live manifest from the running app | data | no | no |
| provider output | untrusted | no (tool calls only) | no |

The rule: a capability is granted only by the build or by a user action. Content cannot grant
one; the worst case is that the user reads a malicious tool result, which is why the validator is
blocking and the git-changes footer always shows what changed. A write-tool turn keeps the same rule:
every write is validated before it touches the VFS, the clean-tree commit is the user's consent
for the turn and Undo restores it.

## 2. Egress

| What | When | Where it is declared |
|---|---|---|
| provider API | `ai.mode: "byo"` | `ai.providers` allowlist, compiled into `connect-src` |
| internal LLM gateway | `ai.mode: "gateway"` | `ai.gateway` URL, compiled into `connect-src` |
| AI web tools (`web_fetch`/`web_image`/`web_download`) | `open`: any HTTPS host the browser can read; `managed`: only origins in `network.connect`; empty list = no tools (D-175) | `network.connect`, compiled into `connect-src` |
| everything else | never | not exposed as a tool |

Notes:

- `connect-src` is per document. The IDE document is allowed the providers; the preview
  document (a separate origin) is allowed only the app's own `/api`. With the preview on the
  same origin there is one allowlist for both, which is why preview isolation is a
  prerequisite for enabling AI in `managed`, not a nicety (D-063, MANAGED-DEPLOYMENT §5).
- the custom base URL (`settings.baseUrl`, used by the `Custom` preset) is a developer
  feature of `open`. A `managed` build rejects it: providers are a deployment decision.
- air-gapped: `ai.mode: "off"` or `ai.mode: "gateway"` pointing at an internal endpoint.
  Both keep the "no direct provider" property; the gateway is infrastructure, not app logic.

## 3. The key

- the BYO key lives in `localStorage` (`vv-ai-settings`) and is never encrypted (D-045: an
  obfuscated key beside its own de-obfuscator is a fig leaf). That is acceptable **only** if
  project code cannot read the IDE origin.
- the key never enters the prompt, the context or a patch. Context assembly excludes
  `.env*`, `.git/**`, IDE settings, stored git credentials and anything matching the
  secret patterns of §6.
- `gateway` mode keeps no key in the browser at all; the gateway owns it server-side.
- enabling AI therefore requires preview isolation. In `managed` the two ship together; in
  `open` the user is warned that a project can read the key.

## 4. Write path

- provider output is untrusted text (`ide/src/ai/response.ts`); source changes go through the
  validated write tools `write_file`/`delete_file`, or one atomic `write_files` batch for a
  coherent multi-file change (D-181/D-20261201). The answer never carries file content or a patch
  set (D-192).
- every write goes through `applyPatch` and the validator (invariant 9), and requires a clean git
  tree with `HEAD` as the turn's checkpoint (`ide/src/ai/chat-writes.ts`,
  `ide/src/ai/git-checkpoint.ts`).
- undo and the project's git history are the audit trail (D-047): a write-tool turn is journaled
  and "Undo this turn" restores exactly its paths from HEAD.
- blocking validator rules required before `managed` may enable AI:
  1. a route without `defineAuthorizedHandler`;
  2. a missing or inaccurate `dbTables`;
  3. a scoped table without its RLS policy;
  4. a raw Drizzle client import outside `@facilis.dev/db`;
  5. a `package.json`, lockfile or `.npmrc` change — rule 11 rejects it in both profiles (O-009);
  6. secret-looking content in a patch;
  7. a path outside the deployment's writable set (open: the project minus the install surface, the VCS/IDE/build state and `AGENTS.md`; managed: the six roots plus `facilis.config.ts`, D-167);
  8. a tool call outside the registered tool set.
  Until these exist, `managed` defaults to `ai.mode: "off"` - fail-closed, not "we will
  add the rules later".

## 5. Instruction handling

- the system prompt delimits every source and states its origin; project content is quoted as
  data.
- `AGENTS.md` is subordinate (D-048): it can describe conventions, not permissions. A project
  imported from elsewhere cannot use it to widen anything.
- the manifest is data: the running app can influence it.
- text the user pastes into the chat is data too.

## 6. Context

The chat reads the project through the PTC tool registry (D-101/D-103) instead of preloading it,
so the boundary is the registry, not a context window.

- sources: the tools return files, analyzer facts, config, manifest and catalogs on request
  (D-045/D-048); the preloaded summary is context, never the whole project.
- never: secrets, other projects, IDE internals, `node_modules` beyond the `.d.ts` it
  already feeds to IntelliSense.
- secret scan before send: redact and tell the user, never send silently.

## 7. Tools

The live registry is the PTC one ([`PTC.md`](./PTC.md)): `list_files`, `read_file`, `search`,
`get_schema`, `get_routes`, `get_config`, `get_manifest`, `get_project_summary`, `validate`, the
preview family (D-111), the project-graph family (D-126), the git family (D-139), the host-side web
family (`web_fetch`, `web_image`, `web_download`, deployment-gated, D-175), the validated source
writes (`write_file`, `delete_file`, `write_files`, D-181/D-20261201) and the MCP client's
`mcp_<server>_<tool>` namespace (D-118). Tool output is data. A tool call is never a capability
grant: source writes still go through the validator — one file, or one atomic batch that is
validated in a single pass — with `validate` as the pre-write check for a change still being
shaped; the answer never carries a patch set
(D-192). Every call is logged.

## 8. Deployment policy surface

```ts
ai: {
  mode: "off",                 // "off" | "byo" | "gateway"
  providers: [],               // allowlisted preset ids, when mode is "byo"
  gateway: null,               // URL, when mode is "gateway"
},
skills: { allow: [] },          // accepted but inert: no skill runtime ships (D-205)
```

`managed` defaults: `ai.mode: "off"`. `open` keeps today's behaviour (presets plus `Custom`)
with a warning when a project can read the key.
