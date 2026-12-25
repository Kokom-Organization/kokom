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

The [real-service acceptance run for b2769ad](https://github.com/Kokom-Organization/kokom/actions/runs/51784719041) failed when Group returned 500 on member leave after PostgreSQL recovery. The ordinary Expense workflow passed. The acceptance script now checks database-backed Identity, rules, Group and Expense reads before continuing writes, uses fresh HTTP connections across deliberate restarts, and waits up to 315 seconds for persisted notification delivery to accommodate the worker's capped five-minute backoff. Successful drills no longer rerun migration containers in cleanup. The complete revised acceptance flow and its downstream database/restore checks passed locally; the fix still needs to be committed, pushed and verified in GitHub Actions.

Unfinished validation:

- Confirm the revised real-service acceptance workflow passes in GitHub Actions after pushing the fix.
- Production certificates, credentials, ingress, alert routing, backup scheduling and representative capacity testing remain deployment inputs.

See PRODUCTION.md for reproduction commands. Expense is not yet certified production complete.
