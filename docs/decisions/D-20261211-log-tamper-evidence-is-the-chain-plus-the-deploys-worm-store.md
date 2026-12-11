# D-20261211-log-tamper-evidence-is-the-chain-plus-the-deploys-worm-store — Log tamper evidence is the chain plus the deploy's WORM store
**Status:** accepted (2026-12-11)

**Context.** D-119 ships one JSONL pipeline: `auto|stdout|file|both` sinks, rotation controlled by
`FACILIS_LOG_MAX_BYTES`/`FACILIS_LOG_KEEP`, and for the audit stream a SHA-256 chain over
`seq`/`prevHash` whose head `file-sink` carries across rotations and restarts. O-019 listed what
is missing: WORM storage, an HMAC-keyed chain, external sinks (S3/Syslog/OTLP) and a
`committed`/`rolled_back` entry per request. D-203 makes telemetry sampled spans and metrics and
explicitly not an audit trail.

**Decision.** The framework contract is **tamper-evident, not tamper-proof**: the chain proves a
local file was not edited without rebuilding the chain; a deploy that needs more ships the stream
to a store the application cannot rewrite (WORM/SIEM), and the framework ships no external sink. A
keyed chain is optional and deferred: `FACILIS_LOG_HMAC_KEY` plus its verification path are added
only for a deployment that must resist a writer who can rewrite the file, because the key has to
live outside the process to mean anything. The `committed`/`rolled_back` entry is dropped: the
audit entry is written while the request runs, outside its transaction (D-119), so a later outcome
marker describes the transaction, not the integrity of the log, and would be one more thing to
trust.

**Rejected.** *WORM as a framework feature* — every deploy target has a different immutable store;
a framework S3/Syslog writer would be a second log pipeline to secure. *HMAC now* — without a
deployment that rotates the key and verifies the chain at consume time, the key is a secret stored
next to the file it protects. *Transaction markers* — they do not detect a rewrite, and the request
log already carries the outcome.

**Consequences.** O-019 is closed as a contract. A deployment that audits reads or needs keyed
chains is an operator task documented in `LOGS.md`; adding HMAC later is a small additive slice
(config + hash + verification), not a redesign.

**Verification.**
| Check | Result |
|---|---|
| `docs/LOGS.md` audit chain section | states tamper-evident, no key, WORM is the deploy's |
| `packages/nitro/src/runtime/logging/audit-chain.ts` | chain covers `seq` and `prevHash`; rotated files verify as one chain |
| `packages/nitro/src/runtime/logging/audit-chain.test.ts` | tamper cases covered |
