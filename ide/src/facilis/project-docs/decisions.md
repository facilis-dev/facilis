# Decisions

The choices this app made, newest first. One entry per choice that a later reader would
otherwise have to guess: what was decided, why, and what was rejected. Keep it short — the code
and `docs/ARCHITECTURE.md` carry the mechanics.

## Format

```
## <date> — <the decision in one line>

**Why.** …

**Rejected.** …
```

## The choices this template already made

## Look is a token contract

`src/styles.css` is the single point of truth for colour, radius, shadow and type; `DESIGN.md`
names the roles and the assistant reads it before writing UI (D-185). A component names a role;
a colour literal in a component is a bug.

**Rejected.** A per-page visual judgement, and a tokens-per-theme layer: the themes are
complete variable sets, so a role flips without a component change (D-044).

## Every table is RLS-scoped or system-only

A table the app role reads or writes enables row-level security and declares its policies; a
table only the system identity may reach declares none (D-136). Nothing in between.

**Rejected.** App-level filtering in the handler: it cannot be checked statically and it fails
open when a query forgets the predicate.

## Auth comes from the declaration

Roles and permissions live in `facilis.config.ts` and nowhere else; `role_permissions` is a
projection written by the release artifact (D-158).

**Rejected.** Roles created at runtime by the app: the declaration is what the analyzer and the
release pipeline read.
