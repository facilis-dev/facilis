# D-20261203-a-development-registration-is-verified-without-an-email — A development registration is verified without an email
**Status:** accepted (2026-12-03)

**Context.** Issue #286, found in the 0.1.13 owner re-test. A generated full-stack project enables
`auth.verification` (D-156), so registration creates a pending account whose mailbox gate the
owner has to clear. In the re-test the assistant did what it was asked ("log in and check the
Spese page"): it registered a throwaway account, read the dev-server log, found a verification
link whose token its own dev-log tool redacts (D-236), and handed the single click back to the
user. The gate was not the cause — D-156 already verifies the account immediately in
`development`/`test` without a webhook, and the register route then consumes the link in the same
request. The link printed by the dev sink was therefore already dead, and the generated project's
docs ("the account is verified immediately and the link is logged") plus a preview prompt that
knew nothing about verification (D-115) invited exactly the retry that cannot work.

**Decision.**

1. The D-156 development fallback is the sanctioned way a generated project is used without the
   owner's mailbox, and it is documented as such. It stays dev-only and fail-closed (D-146): only
   an explicit `development`/`test` takes it; an unset or unknown `NODE_ENV` is production, where
   delivery without `FACILIS_EMAIL_WEBHOOK_URL` throws and the account stays unverified.
2. The project's dev sink announces the outcome — the address is verified automatically on
   registration and no link is involved — and never prints the link, because the caller consumes
   the token in the same request. Secret redaction in the IDE's tool output is unchanged.
3. The generated project documents the behaviour in its README and `docs/AUTH.md`, and the preview
   prompt teaches the assistant to register and log in, never to chase a verification link from
   `dev_logs`, and to ask the user only when login answers `email_unverified` (a production-style
   build).
4. No seeded demo account and no additional verification route: the account a development
   registration creates is already verified, so neither is needed for a usable project.

**Rejected alternatives.** *Option A, a documented demo account seeded into the full-stack
template* (the issue's smallest option): D-115 and D-20261129 already rejected seeding a demo
user — the row is app data, the template does not own its tables' contents, and it would put a
working credential in every generated project, behind a seed step that must itself be dev-gated
to stay out of production. A verified registration gives the same "usable at once" property
without a credential or a new write path. *Option B as an extra dev-only verify route*: the
shortcut already exists at registration time; a second route would be a request-time
authentication bypass shipped in every project — bounded by invariant 6, but still a new surface
for a flow the framework already completes. *Option C, only teaching the assistant to ask
earlier*: it preserves the loop this issue reports and leaves a dead link in the log.

**Consequences.** A development project is usable at once by a person and by the assistant, with
no mailbox and no manual step, and the log no longer advertises a token that cannot be used. A
development deploy that configures a webhook keeps the real mailbox flow, so the shortcut is not a
hidden way to skip it, and a production deploy is unchanged (webhook or every new account stays
unverified). The trade-off accepted is that the shortcut is invisible in production by
construction, so a production-style build still requires the owner's mailbox: that is the gate
D-156 decided to keep, and the prompt now says so instead of retrying.

**Verification.** `examples/todo-app/server/utils/email-verification.test.ts` (dev notice without
a link, `test` counted as development, fail-closed production, webhook post with and without the
bearer token, a rejected webhook, the link's preview prefix and public origin),
`ide/src/ai/prompt.test.ts` (the login guidance), `ide/src/facilis/starter-contract.test.ts`
(the generated delivery, README and `docs/AUTH.md`), plus `pnpm lint`, `pnpm typecheck`,
`pnpm test` and `pnpm build`.
