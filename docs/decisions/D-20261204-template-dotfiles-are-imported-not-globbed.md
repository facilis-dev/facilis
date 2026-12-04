# D-20261204-template-dotfiles-are-imported-not-globbed — Template dotfiles are imported, not globbed

**Status:** accepted (2026-12-04)

**Context.** Every template inlines its example app as raw text with
`import.meta.glob(..., { query: "?raw" })`. The pattern lists named the example's
dotfiles as ordinary entries (`"../../../examples/todo-app/.gitignore"`), and under
Vitest that works: `exampleProjectFiles()` returns `.gitignore` and the drift test
compares it byte for byte.

The build is not the test. In a production `vite build` the glob matcher never returns a
dotfile, whatever the pattern says (Vite 8.3.5, reproduced with a two-file fixture), so
the emitted template shipped **no** `.gitignore` and no `.env.example` — silently, with
every test green. A scaffolded project therefore arrived without ignore rules,
`scm.init` seeded its fallback (D-181's default), the IDE's own install wrote
`package-lock.json`, and the clean-tree gate paused the first AI write for a file nobody
edited (#301). The same build gap had already been worked around once by adding the
lockfiles to the templates' `.gitignore` — which the build then never shipped, so the
workaround could not take effect.

**Decision.**

- A template's dotfiles are imported directly, one `?raw` import per file, and merged
  into the file map by `exampleSources(rawSources, exampleDir, dotfiles)`. They are never
  glob patterns.
- No template module may name a dotfile in its `import.meta.glob` pattern array.
  `ide/src/facilis/template-dotfiles.test.ts` reads the four template modules and fails if
  a dotfile comes from the glob or is not imported.
- A template test compares the shipped dotfiles with the example file on disk
  (`example-template.test.ts`), so a dropped import fails as a missing key instead of
  passing through the map that was built from it.
- `DEFAULT_GITIGNORE` (the fallback for a repository with no ignore file of its own)
  carries the same package-manager output the templates ignore, so the gate cannot pause
  on `package-lock.json` in a plain folder either.

**Consequences.** The scaffold now ships the ignore rules and the generated
`.env.example` the docs promise (D-224), and the first AI write on a fresh project no
longer pauses. The invariant is checked at the source level because the failure is
invisible at runtime: the same pattern compiles differently in the test transform and in
the build. Any future template file whose name starts with a dot follows the same rule.
