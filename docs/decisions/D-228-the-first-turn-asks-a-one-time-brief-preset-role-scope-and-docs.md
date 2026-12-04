# D-228 — The first turn asks a one-time brief: preset, role scope, and docs
**Status:** accepted (2026-11-29)

**Context.** In the 0.1.12 owner trial, two prompts a non-expert would write ("gestione bollette",
"album di foto") produced working apps that nobody had briefed. The first asked no question at all;
the second asked one — whether a photo detail was its own route — and nothing about the three
decisions the owner actually cares about: what the app looks like, who may do what, and where its
documentation lives. The assistant did not improvise. D-186 tells it to "decide style, naming and
file placement yourself; never ask about those", and the UI-pattern section applies "without
asking". The look came from the template's `DESIGN.md` verbatim, `bills:read`/`bills:write` were
granted to `user`, `manager` and `admin` in the same turn, and the 39 changed files across both
runs contain no documentation, because a generated project has no `docs/` to write into.

Two of the three questions already have an answer in the product. D-185 ships two complete visual
presets, `institutional` (default) and `editorial`; D-186 established the "one short question with
a default and the alternative" form for information architecture, and accepted its cost ("one turn
on ambiguous requests, saving the rebuild"). The third — documentation — is a missing file layout,
not a missing choice.

**Decision.**

1. **A project with no brief asks at most three closed questions, once, on its first turn — and
   only when the request leaves them open:** the visual preset (`institutional` default /
   `editorial`), the role scope of the resource the request introduces (who reads it, who writes
   it), and the documentation set (which project docs it gets, and in which language). Each
   question carries the default it would apply and the alternative, in the D-186 form; a request
   that already answers one is not asked about it. If the user does not answer, the defaults apply
   and the final message says which were used.
2. **The answers are written where the prompt already looks.** The preset and any style overrides
   go to `DESIGN.md` (D-185); the role scope goes to the permissions and roles of
   `facilis.config.ts` (rule 8, which keeps forbidding invented roles); the documentation set is
   the `docs/` layout of the template. The brief is asked once because the files carry it
   afterwards: a later turn reads them instead of asking again.
3. **The auth question is about scope, not mechanism.** The framework ships password accounts with
   email verification (D-156) and SSO (D-120), but the generated template ships password + RBAC and
   exposes no provider choice at creation. Asking "which authentication?" would promise a
   configuration the product does not offer; the brief asks who may do what for the new resource
   instead.
4. **D-186's "never ask about style" is narrowed, not removed.** The assistant still decides type,
   spacing, component choice, naming and file placement, and still applies the pattern catalog
   without asking; the only new question is the preset, once, at creation. The catalog remains the
   default, and an explicit user sentence still overrides any of it.

**Consequences.** `prompt-patterns.ts` gains the brief next to "Ask before you guess", and "never
ask about those" becomes "never ask about type, naming or placement; ask the preset once, at
project creation". The brief costs one turn on a new project and saves rebuilding a look or a role
model the owner never chose — the same trade D-186 accepted for layout. The files it writes into
arrive with the template change (#255), and reading `docs/` back into the prompt is #259. Nothing
here is a validator rule: a design choice is reviewed by a human, not proven by a static check, and
D-185's consequence stands — existing projects keep their look, because the brief runs at creation.

**Rejected.** A separate onboarding wizard before the chat (a second surface to maintain); asking
the three questions on every turn (the brief removes friction, it must not add it); inferring the
preset from the first message (a guess the owner never sees and cannot correct); asking about the
auth mechanism (there is no configuration to receive the answer).

**Update (2026-12-03, #290).** Two live 0.1.13 runs showed the brief degrading on a *concrete*
request. Run A asked one information-architecture question and none of the three, then named the
defaults only at the end of the build turn, after 21 files; run B asked three in the designed
shape, but the docs question was dropped in both. "At most three, only for what the request
leaves open" was read as "zero is fine", and "no answer within the turn: apply the defaults and
name them in the final message" was satisfied after the writes rather than in the answering turn.
The section now orders the brief ahead of "Ask before you guess" inside the same budget of at most
three; states that a concrete request which never names a preset still leaves it open, so the
preset always takes one slot; gives the role scope the second slot when the request is silent on
it; allows the docs item to fold into the preset line but forbids dropping it; and makes the first
answer the brief turn — the questions, or the three defaults stated in full, and no patch set, no
write until the user answers or waves it through. Wording only: no validator rule, and the
at-most-three budget is unchanged.
