# D-20261206-the-assistant-declares-a-secret-the-user-supplies-its-value — The assistant declares a secret; the user supplies its value

**Status:** accepted (2026-12-06).

**Context.** A Facilis app declares what a deployment can change in `facilis.config.ts`: a
credential is a `runtime` key with the `{ secret: true }` marker, and the value comes from the
environment of the process that runs the app (D-224). Nothing told the assistant that. Its write
contract said "Never put secrets, tokens, API keys or credentials in any file", and its server
rule presented `process.env` as the way to read one, so a user who asked "how do I test my app
with my Stripe key?" got no workable answer: the declaration surface was never mentioned, the
handoff was never mentioned, and the one instruction the model had reads as "you cannot test
with a key at all". The rules had also drifted from D-224: `process.env` in project code is the
`no-direct-env` warning, and `publicConfig()` replaced `import.meta.env` for client values.

The first version of this change told users to put the value in the project's `.env`. Booting
the IDE disproved it: Nitro's dev dotenv loader calls `node:util.parseEnv`, which the
WebContainer's Node runtime does not implement, so a `.env` at the project root kills the dev
server (`TypeError: …parseEnv is not a function` in `readEnvFile → loadDotenv → setupDotenv`).
The file is fine on Node outside the IDE; inside it, the value has to be in the environment of
the dev-server process, and the IDE has no environment panel. O-022 records that gap.

**Decision.** The secret model is documented once, in [SECRETS.md](../SECRETS.md), and the
assistant is taught the handoff in the system prompt:

- **The declaration is code, the value is environment.** A credential is a `runtime` key
  declared `{ secret: true }` in `facilis.config.ts`; its environment variable is `FACILIS_` +
  UPPER_SNAKE(key). Nothing secret is ever a `public` key.
- **In the IDE the user supplies the value to the dev server.** The assistant tells the user —
  in the turn's message, in their language — the exact line to type in the terminal:
  `FACILIS_<KEY>=<value> npm run dev`. It never suggests a `.env` in the IDE (it stops the
  server) and never points at an environment panel (there is none). The Run button does not
  carry the variables; that is the accepted limitation until O-022.
- **Outside the IDE** the same variable comes from `.env` / `.env.local` (the dev server on
  Node loads them) or, in production, from the operator's environment.
- **The assistant never handles the value.** It does not ask for it in the chat, does not write
  it into a file, the answer or a log, and does not repeat one. The write tools cannot reach
  `.env` under the managed policy (the writable roots are `server/`, `src/`, `db/`, `lib/`,
  `components/`, `locales/` and `facilis.config.ts`), and the read tools already refuse
  `.env*` (PTC §6), so the value cannot cross the model.
- **Prompt changes.** `prompt-secrets.ts` carries a `## Secrets and configuration values`
  section; rules 10 and 11 point at `publicConfig()` and `ctx.runtime`; the write contract says
  *never write a secret value* instead of *never put secrets in any file*. SPEC §9.2 gains rule
  18, and §7.1 names the dev-server environment.
- **No secrets UI and no new validator rule.** A "secret in source" validator rule is the
  separate future item D-084 already names; the honest fix for the IDE is O-022, not a second
  store.

**Rejected.** *A secrets panel in the IDE now* — it would need a store the app's dev server
reads, which is exactly what O-022 has to decide; inventing one inside this change would add a
second truth before the first one works. *.env in the IDE* — it kills the boot (above).
*Letting the assistant write the value into a file* — the value would cross the chat provider and
the write journal, and the managed writable roots deliberately exclude it; the user typing one
line in a terminal is cheaper and safer than the model holding the value. *Leaving the prompt as
it was* — it actively taught both halves wrong: no declaration surface, and `process.env` as the
server API. *Only fixing the docs* — the assistant is the surface the user asked, and its rule
said the opposite of the correct flow.

**Consequences.** The assistant now has a procedure: declare the key, write the server code, and
end the turn with the line the user types. The value never enters a commit, a log or the model.
Cost: about five prompt lines per turn, and the IDE's Run button still cannot carry a secret
until O-022 — the user starts the server themselves when they need one.

**Verification.** `ide/src/ai/prompt.test.ts` asserts the section and the write-contract
wording; `node scripts/check-decisions.mjs` and `scripts/check-file-length.mjs` pass;
`pnpm --filter @facilis.dev/ide typecheck` and the package's prompt tests stay green. The
`.env` failure itself was observed in the IDE's dev log (`…parseEnv is not a function`), which
is why the documented route is the process environment.
