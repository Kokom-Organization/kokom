# Expense handoff

Implemented: real Identity/Group contracts, financial access checks and retained membership history, scoped service credentials, durable notification delivery with atomic receiver receipts, readiness and protected metrics, deployment templates, database-role scripts, monitoring rules and a recovery runbook.

Verified locally on 2026-12-25:

- 58 Expense unit tests and one real Identity/Group contract test passed.
- All eight Expense PostgreSQL/Valkey integration tests passed, with none skipped.
- All three Group PostgreSQL/Valkey integration tests passed, including concurrent notification receipt deduplication and retained financial membership history.
- Expense TypeScript and the Identity/Group/Expense container builds passed.
- Real PostgreSQL-backed lifecycle acceptance passed with load and fault checks enabled: concurrent settlement idempotency, former-member permissions, worker restart without a user session, notification replay deduplication, and Group/Valkey/Identity/PostgreSQL outage recovery.
- Local load sample: 200 balance reads at concurrency 10, p95 142 ms. This is a local sample, not a production capacity result.
- A backup restored successfully into a fresh scratch database; financial totals, settlement idempotency keys, outbox state, membership history and receiver receipt counts matched. The drill removed the scratch database afterward.
- Expense formatting checks passed.

The recovery fix was committed as `3dc2b27`. The revised [real-service acceptance workflow passed for 3480480](https://github.com/Kokom-Organization/kokom/actions/runs/51890039198); its result was verified on 2026-12-26. It checks database-backed readiness after deliberate restarts and allows the persisted notification worker's five-minute backoff before asserting delivery.

Unfinished validation:

- New M3 frontend, smoke and shared-package changes require their own GitHub Actions run after publication. See `docs/M3-STATUS.md` for current local verification.
- Production certificates, credentials, ingress, alert routing, backup scheduling and representative capacity testing remain deployment inputs.

See PRODUCTION.md for reproduction commands. Expense is not yet certified production complete.
