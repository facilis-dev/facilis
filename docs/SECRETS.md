# Secrets and configuration values

**Status:** implemented (D-20261206; `.env` works in the IDE from the v1.14.0 pin,
D-20261210-the-vendor-pin-follows-facilis-main).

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
the dev server loads it at boot, and nothing reaches a commit. That is the whole flow:

1. Create `.env` in the project root — the Explorer shows dotfiles, so it is created and edited
   like any other file, and it never appears in Source Control.
2. Copy the lines you need from `.env.example` (generated from `facilis.config.ts`, every line
   commented) and fill only their values.
3. Restart the app with **Run**. The IDE's dev server reads the file as part of its own boot;
   there is no terminal step.

The file works in the IDE because the pinned runtime carries the fix: Vivari v1.14.0 ships upstream
#91, which implements `node:util.parseEnv` and `process.loadEnvFile()`, so Nitro's dotenv loader no
longer dies before the dev server starts (D-20261210-the-vendor-pin-follows-facilis-main; the crash
was issue #7 and open item O-022).

The value is readable server-side as `ctx.runtime.<key>`; the client never sees it. Node's
precedence rule still applies: a variable already set in the process environment wins over the
file, so a deployment can override a development value without editing it.

## Supplying the value outside the IDE

The same declaration, with the environment supplied by whoever runs the process:

- **Local development from the repository:** `.env` (or `.env.local`) at the project root
  works the same way and the dev server loads it at boot, inside the IDE and outside it. The
  templates ship `.env.example`, the generated list of every declared key with every line
  commented; copy it and fill only what you need. `.gitignore` carries `.env*` with `!.env.example`, so it is never staged —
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
- it **tells the user**, in the turn's message and in their language, to create `.env` in the
  project root, copy the line from `.env.example` and fill the value, then restart with Run; it
  never asks for the value, never points at an environment panel (there is none), and never
  sends them to a terminal;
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
| `unknown-env` / `known-env-undeclared` at boot | a `FACILIS_*` name the `runtime` section does not declare (typo, or the declaration is missing) |
| `empty-secret` at boot | the variable is exported but empty — omit it or set a value |
| the subsystem refuses at runtime | the declared secret has no value and resolved to `null` |
| the app keeps the old value | the server was not restarted with the new environment |
| `no-direct-env` warning | app code reads `process.env`; declare the key and use `ctx.runtime` |
| `runtime-key-undeclared` | code reads `ctx.runtime.X` without a declaration for `X` |
