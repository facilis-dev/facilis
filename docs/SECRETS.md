# Secrets and configuration values

**Status:** implemented (D-20261206).

A secret has two halves and Facilis keeps them in different places: the **declaration** is code
and is committed, the **value** is environment and is never written anywhere a commit can reach.
This page is the contract for both — in development (the IDE), in production, and for what the
assistant may and may not do. The runtime model behind it is D-224; the AI rule is SPEC §9.2
rule 18.

## Three surfaces, one owner each

| surface | declared in | read by | value comes from | in git |
|---|---|---|---|---|
| `runtime` | `facilis.config.ts` → `runtime` | server code, `ctx.runtime.<key>` | the file's literal, or the process environment | the declaration only |
| `public` | `facilis.config.ts` → `public` | client code, `publicConfig()` | the file, or `FACILIS_PUBLIC_<KEY>` at build time | the declaration, baked into the bundle |
| the environment | not code | the framework at boot | the developer (`.env`, or the shell that starts the server) — the operator in production | no |

A secret is a **`runtime` key declared `{ secret: true }`**. It is never a `public` key: a
browser has no environment, and anything under `public` is baked into the client bundle at
build time.

## Declaring a secret

```ts
// facilis.config.ts — committed; it names the source, never the value.
export default defineConfig({
  runtime: {
    stripeSecret: { secret: true },
    logLevel: "info",
  },
  public: { appName: "Billing" },
});
```

The environment variable is `FACILIS_` + UPPER_SNAKE(key): `stripeSecret` is
`FACILIS_STRIPE_SECRET`. The resolved value is a `SecretString` — its string, JSON and
`inspect` forms are `[redacted]`, so a log line or a serialised context cannot leak it.

The declaration is checked at boot:

- a `FACILIS_*` name that maps to no declared key is fatal (`unknown-env`, or
  `known-env-undeclared` when it maps to a known key the file forgot);
- a declared secret with no value resolves to `null` and the subsystem that needs it refuses;
- a declared secret exported **empty** is fatal (`empty-secret`) — omit it instead.

## Supplying the value in the IDE (development)

The value belongs in the project's **`.env`**: the template's `.gitignore` already excludes it,
the dev server loads it at boot, and nothing reaches a commit. That is the whole flow — create
`.env` from `.env.example`, fill the line, restart the app.

**It does not work yet, for a runtime reason outside the framework.** The WebContainer's Node
exposes `node:util.parseEnv` as a non-function, and Nitro's dotenv loader calls it, so the dev
server dies before it starts ([Vivari issue #7](https://github.com/kele23/vivari/issues/7), open
item O-022). Until that runtime fix lands, the value goes in the environment of the process that
runs the app, through the run shell:

1. Stop the app, or open the project's terminal.
2. Start the dev server there yourself, with the variable in front of the command:

   ```
   FACILIS_STRIPE_SECRET=sk_test_... npm run dev
   ```

   The shell exports it for that process only: it is not written to a file, not committed, and
   gone when the shell ends. Several variables go in front of the same command, space-separated.
3. The value is readable server-side as `ctx.runtime.stripeSecret`; the client never sees it.

The Run button starts the dev server **without** your variables, so a secret is not part of the
managed run until the bug below is fixed: you start the server yourself when you need it.

### Known limitation: `.env` stops the IDE's dev server (Vivari #7)

A `.env` file in the project root makes the WebContainer's dev server fail to start:

```
TypeError: oe.parseEnv is not a function
    at readEnvFile → loadDotenv → setupDotenv (Nitro)
error when starting dev server
```

Nitro reads `.env` with `node:util.parseEnv`, and the VM's runtime exposes that export as a
non-function, so c12's `dotenv` fallback is skipped. The file is harmless to the build (the
loader runs in dev only) but it kills the preview. The runtime fix is
[Vivari #7](https://github.com/kele23/vivari/issues/7); O-022 tracks it from this side. Delete the
file and use the run shell above until it lands.

## Supplying the value outside the IDE

The same declaration, with the environment supplied by whoever runs the process:

- **Local development from the repository:** `.env` (or `.env.local`) at the project root
  works, because there the dev server runs on real Node. The templates ship `.env.example`,
  the generated list of every declared key with every line commented; copy it and fill only
  what you need. `.gitignore` carries `.env*` with `!.env.example`, so it is never staged —
  but an export or download of the project folder carries it: do not hand that folder around.
- **Production:** the operator sets `FACILIS_*` variables in the platform's environment; no
  file is read from the repository. `pnpm facilis:env --dir <app>` prints `KEY | SOURCE |
  VALUE` per key (secrets redacted) and `--example` regenerates `.env.example` from the
  config — it is generated, never hand-written, and never holds a value.

Never put the value in `.env.example`, in `facilis.config.ts`, in source, in a locale, in
docs, in a fixture or in the chat. The key you use while testing should be a test-mode key with
its own limits and revocation.

## What the assistant does

The assistant has the same split, and it follows it on every turn:

- it **declares** the key (`{ secret: true }`) and writes the server code that reads
  `ctx.runtime.<key>`;
- it **never asks for the value in the chat**, never writes it into a file or the answer, and
  never repeats one it saw;
- it **tells the user**, in the turn's message and in their language, how to put the variable
  in the dev server's environment — in the IDE, the exact
  `FACILIS_<KEY>=<value> npm run dev` line to type in the terminal; it never points at an
  environment panel (there is none) and never suggests creating a `.env` in the IDE (it stops
  the server);
- it cannot write the value anyway: a managed build's write tools stop at the writable roots
  (`server/`, `src/`, `db/`, `lib/`, `components/`, `locales/`, `facilis.config.ts`), and the
  read tools refuse `.env*` (PTC §6), so the value never crosses the model;
- when the app fails to boot after the change, it reads the dev log and reports the code
  instead of guessing.

The section lives in the system prompt (`ide/src/ai/prompt-secrets.ts`) so it ships with every
turn, not with a template.

## Failure modes

| symptom | cause |
|---|---|
| the dev server dies on start: `…parseEnv is not a function` | a `.env` in the project root inside the IDE — delete it, use the run shell (O-022) |
| `unknown-env` / `known-env-undeclared` at boot | a `FACILIS_*` name the `runtime` section does not declare (typo, or the declaration is missing) |
| `empty-secret` at boot | the variable is exported but empty — omit it or set a value |
| the subsystem refuses at runtime | the declared secret has no value and resolved to `null` |
| the app keeps the old value | the server was not restarted with the new environment |
| `no-direct-env` warning | app code reads `process.env`; declare the key and use `ctx.runtime` |
| `runtime-key-undeclared` | code reads `ctx.runtime.X` without a declaration for `X` |
