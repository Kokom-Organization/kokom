# Expense handoff

Implemented: real Identity/Group contracts, financial access checks and retained membership history, scoped service credentials, durable notification delivery with atomic receiver receipts, readiness and protected metrics, deployment templates, database-role scripts, monitoring rules and a recovery runbook.

Verified locally:

- 58 Expense unit/real-service contract tests passed.
- 3 shared authentication tests passed.
- 18 Group regression tests passed before the final schema relation annotation.
- Expense TypeScript and the Identity/Group/Expense container builds passed.
- Real PostgreSQL-backed lifecycle acceptance passed, including concurrent settlement idempotency and former-member permissions.
- Local load sample: 200 balance reads at concurrency 10, p95 177 ms.

Unfinished validation:

- The extended restart-recovery acceptance test timed out waiting for the receiver notification after restarting Expense and Group. Expense subsequently logged delivery. Diagnose retry timing and verify the receiver before marking this check passed. The remaining dependency-outage checks in that run did not execute.
- The added database regression cases and backup-restore drill have not yet been run against the final images.
- The final Group schema relation annotation needs schema validation and a rebuild.
- Production certificates, credentials, ingress, alert routing, backup scheduling and representative capacity testing remain deployment inputs.

Changes are uncommitted. Local acceptance containers were stopped at handoff; their volumes are retained. See PRODUCTION.md for reproduction commands. Expense is not yet certified production complete.
