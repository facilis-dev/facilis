# D-20261206-client-surface — Client surface
**Status:** accepted (2026-12-06)

**Context.** D-226 and SPEC §8.9 make every non-standard **server** capability a declared surface:
raw routes, server extensions, raw db access, raw SQL and dynamic code are resolved by
`@facilis.dev/analyze`, gated on build, shown in the IDE and exported in `security-surface.json`.
The **client** has no equivalent: browser permission APIs (`getUserMedia`, geolocation, notifications,
clipboard) are neither detected nor declared anywhere, `security-surface.json` carries no client
facts, and the preview iframe in `ide/src/components/ide/PreviewPanel.tsx` sets `sandbox` without
`allow` (Permissions Policy), so a capability is requested or blocked by browser defaults with
nobody able to see it. This decision lands the contract before any implementation; the rest of
epic #312 implements it.

**Decision.**

1. **Closed, versioned capability set v1.** The only declarable client capabilities are `camera`,
   `microphone`, `geolocation`, `notifications`, `clipboard-read` and `clipboard-write`. The set is
   defined once in `@facilis.dev/core` (`CLIENT_CAPABILITY_KINDS`, `ClientCapabilityKind`) and is
   closed: a prompting API outside the set cannot be declared in v1. The documented extension path
   is `display-capture`, `wake-lock`, `midi`, `usb`, `serial`, `bluetooth` and `idle-detection`:
   adding any of them is a contract change (a new or amended decision, SPEC §8.9 and the core
   constant), never a project-level opt-in. Until then a use of one of these APIs is `unknown` and
   fails a production build.

2. **A declaration is disclosure, never authorization.** Declaring a capability grants nothing and
   is never consent: the browser prompt and the end user decide. The declaration makes the request
   visible and reviewable; the DSL never weakens, replaces or skips the browser prompt.

3. **Two levels of declaration that must agree.**
   - **Project policy** in `facilis.config.ts`:

     ```ts
     client: {
       capabilities: [{ kind: "camera", reason: "Scan the QR code in the asset form" }],
     }
     ```

     `client` is optional (absent means no declared capabilities). Each entry has a `kind` from the
     v1 set and a non-empty `reason` (trimmed length > 0), and a `kind` appears at most once.
     Unknown kind, empty reason and duplicate kind are config errors.
   - **Call site** `requestClientCapability(kind, { reason, request })` imported from the
     browser-safe subpath `@facilis.dev/core/client`:

     ```ts
     import { requestClientCapability } from "@facilis.dev/core/client";

     const result = await requestClientCapability("camera", {
       reason: "Scan the QR code in the asset form",
       request: () => navigator.mediaDevices.getUserMedia({ video: true }),
     });
     if (result.outcome !== "granted") return;
     const stream = result.value;
     ```

     Both reasons must be non-empty; the analyzer cross-checks the call site against the policy: the
     kind must appear in `client.capabilities` and the call-site reason must equal the policy reason
     (exact string equality after trimming). A difference is a mismatch finding, never a silent pass.
     The DSL executes `request` against the real browser API and reads the permission outcome. The
     analyzer requires every prompting API call to sit inside the `request` callback of a DSL call
     for its kind; a single browser operation that requests two kinds (for example
     `getUserMedia({ video: true, audio: true })`) needs an enclosing DSL declaration for each kind
     (nested DSL calls are allowed) or is split into one request per kind. A malformed declaration
     (empty reason, kind outside v1, missing `request`) throws before any prompt.

4. **Four classes with D-226 semantics.** A production build fails on `undeclared` and `unknown`;
   dev reports the same issues as warnings and still serves.

   | Class | Meaning |
   |---|---|
   | `standard` | `navigator.permissions.query` observation (does not prompt; allowed without declaration) |
   | `declared` | prompting API invoked through the DSL with a non-empty call-site reason matching the policy's non-empty reason for that kind |
   | `undeclared` | prompting API outside the DSL; DSL call whose kind is not in the policy; call-site reason differs or is empty |
   | `unknown` | the analyzer cannot resolve the kind, reason or declaration (dynamic kind, unresolvable callee, parse failure) or the prompting API is outside the v1 set |

   `navigator.permissions.query` is allowed without declaration (it does not prompt); every
   prompting API requires the DSL. The v1 kind-to-API mapping:

   | Kind | Prompting API |
   |---|---|
   | `camera` | `navigator.mediaDevices.getUserMedia` requesting video |
   | `microphone` | `navigator.mediaDevices.getUserMedia` requesting audio |
   | `geolocation` | `navigator.geolocation.getCurrentPosition` / `watchPosition` |
   | `notifications` | `Notification.requestPermission` and `new Notification` |
   | `clipboard-read` | `navigator.clipboard.read` / `readText` |
   | `clipboard-write` | `navigator.clipboard.write` / `writeText` |

   Cross-check findings are exported in `mismatches[]`: `undeclared-kind` (DSL kind absent from
   the policy; the usage is `undeclared` and the build fails), `reason-mismatch` (call-site reason
   differs from the policy; the usage is `undeclared` and the build fails) and `unused-declaration`
   (policy kind with no call site; a warning that is exported and shown, build passes). Duplicate
   declarations are rejected by the config schema.

5. **One fact set computed once.** `Analysis.client` in `@facilis.dev/analyze` computes the client
   facts once (policy entries, call sites, classes, mismatches, unknowns). The build gate, the IDE
   and the artifact consume the same facts; no consumer re-scans the project (D-092).

6. **Runtime report.** Each DSL invocation emits exactly one `ClientCapabilityOutcome` for its
   permission decision: `granted`, `denied`, `dismissed` or `unsupported`, and resolves with a
   `ClientCapabilityResult`:
   - `granted`: the browser accepted the prompt or the permission was already granted and `request`
     succeeded; the call resolves with `{ outcome: "granted", value }`.
   - `denied`: the browser reports permission denied, including blocked by Permissions Policy. Where
     the browser cannot distinguish a dismissal from a denial (MediaDevices, Geolocation and
     Clipboard `NotAllowedError`), the outcome is `denied`.
   - `dismissed`: the user closed the prompt without a decision and the API exposes it (for example
     `Notification.requestPermission()` resolving `"default"`).
   - `unsupported`: the capability API is absent before any prompt.

   On `denied`, `dismissed` or `unsupported` the call resolves with `{ outcome }` and no `value`.
   Technical failures unrelated to permission (device not found or busy, over-constrained constraints,
   timeout) reject with the original browser error and record no outcome.

   Each report is `{ kind, outcome, reason, at }` (`at` an ISO timestamp) and is emitted by the DSL
   to the session-only client outcome channel in `@facilis.dev/core/client`; the IDE consumes it for
   the permissions panel (epic #312). It is never persisted beyond the session (no server log, no DB,
   no artifact, no telemetry) and resets on reload.

7. **Artifact `security-surface.json`.** The client facts are added as an additive `client` section
   under `version: 1`. The document stays deterministic (no timestamps, sorted arrays; the same
   commit produces the same bytes) and the dev route `/__facilis/security-surface.json` serves the
   same bytes.

   ```jsonc
   "client": {
     "summary": { "standard": 0, "declared": 1, "undeclared": 0, "unknown": 0 },
     "declared": [
       { "kind": "camera", "reason": "Scan the QR code", "source": { "file": "facilis.config.ts", "line": 12 } }
     ],
     "used": [
       { "kind": "camera", "class": "declared", "reason": "Scan the QR code", "source": { "file": "src/scanner.tsx", "line": 8 } }
     ],
     "mismatches": [
       { "kind": "microphone", "code": "unused-declaration", "source": { "file": "facilis.config.ts", "line": 13 } }
     ],
     "unknown": [{ "code": "client-capability-unknown", "reason": "...", "source": { "file": "src/x.ts", "line": 3 } }]
   }
   ```

   - `summary`: counts of `used[]` entries by class (nonnegative integers).
   - `declared[]`: the project policy entries sorted by `kind`, each with `kind`, non-empty `reason`
     and the `source` of the entry in `facilis.config.ts`.
   - `used[]`: one entry per detected call site (prompting API use or permissions query), sorted by
     `source.file`, `source.line` and then `kind`; `kind` is `null` only for `unknown`, `reason` is
     the call-site reason or `null`, and `class` is one of the four classes.
   - `mismatches[]`: cross-check findings sorted by `kind`, `code`, `source.file` and
     `source.line`; `code` is `undeclared-kind`, `reason-mismatch` or `unused-declaration`;
     `policyReason` and `callSiteReason` are present when applicable; `source` is the call site, or
     the config entry for `unused-declaration`.
   - `unknown[]`: analyzer unknowns in the same `{ code, reason, source }` shape as the server
     `unknown` bucket, sorted by `source.file`, `source.line` and then `code`.

   Additive fields keep `version: 1`; removing or renaming a field, or changing class or code
   semantics, is a breaking change and bumps the document version.

8. **Preview and deployment policy.** The preview iframe's `allow` (Permissions Policy) is derived
   from the project policy only: it lists only declared capabilities, a declaration still grants
   nothing, and the browser prompt still runs (epic #312, child #310). No capability is added to the
   preview iframe by hand. Emitting deployment `Permissions-Policy` headers is out of scope until a
   deployment-target decision exists; the artifact carries the policy value (`declared[]`) only.

**Consequences.** Prompting browser APIs are no longer invisible: a production build fails on any
`undeclared` or `unknown` client capability use, dev reports warnings and serves, and the artifact
gains a `client` section under `version: 1` (consumers validating the strict document schema accept
the new section). Extending the capability set is a contract change, not a config flag. No browser
prompt is weakened, replaced or skipped, and a declaration is never authorization.

Written by an AI agent on behalf of @kele23
