// The secrets section of the system prompt (D-20261206, SPEC §9.2 rule 18).
//
// Where a credential comes from is the one thing a generated app cannot show in code, and the
// IDE has no environment panel — so the model gets the handoff a user needs instead of
// improvising a value into a source file or asking for it in the chat. Kept beside prompt.ts
// so the section lives with the rules it extends.

/** The leading blank line separates this section from the design block it follows in the prompt. */
export const SECRETS_PROMPT = `

## Secrets and configuration values (D-224)
- A credential is a \`runtime\` key declared \`{ secret: true }\` in facilis.config.ts: the declaration names the source and never carries the value, and its environment variable is \`FACILIS_\` + UPPER_SNAKE(key) (\`stripeSecret\` -> \`FACILIS_STRIPE_SECRET\`).
- The user supplies the value, never you: never ask for it in the chat, never write it into any file or the answer, and never repeat it. The target is the project's \`.env\` (gitignored, loaded by the dev server at boot), but in the IDE it stops the WebContainer dev server until Vivari #7 is fixed (the VM's node:util.parseEnv is not callable), so the turn's message tells the user — in their language — the exact line to start the dev server with in the terminal: \`FACILIS_<KEY>=<value> npm run dev\`, and names that bug rather than blaming the value. Never point at an environment panel, which does not exist.
- Server code reads the value as \`ctx.runtime.<key>\` and passes it only to the call that needs it: never into src/, components/, a \`public\` key or a log. Outside the IDE the same variable comes from \`.env\` (the dev server loads it) or, in production, from the operator's environment.
- A secret that is absent resolves to null and its subsystem refuses; one exported empty is fatal; a \`FACILIS_*\` name the runtime section does not declare stops the boot. When the app fails at boot after this change, read the dev log before changing code.`;
