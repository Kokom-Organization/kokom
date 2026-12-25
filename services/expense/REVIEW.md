# Explain Expense Service in your review

## The request journey

1. server.ts starts HTTP on 4005 and gRPC health on 5005. Each process owns only the Expense schema.
2. app.ts assigns a request ID and parses JSON.
3. expense-api.ts verifies the token through the Access adapter.
4. access.ts uses jose to verify RS256 tokens against Identity's public JWKS. It calls Group over gRPC to check membership. The caller's bearer token is forwarded in gRPC metadata and each call has a two-second deadline.
5. The domain functions validate amounts and calculate splits. They have no network or database dependency.
6. Prisma saves the expense and its splits in a database transaction. A group-level PostgreSQL advisory lock serializes ledger writes for the same group.
7. PostgreSQL returns the record. The HTTP layer converts BigInt cents to safe JSON numbers.
8. Balances are computed from active expenses and settlements in a PostgreSQL repeatable-read snapshot. Balance responses bypass cache to avoid a stale refill racing a committed write. Valkey still caches public keys.

## Explain these terms

| Term               | Meaning in this project                                                     |
| ------------------ | --------------------------------------------------------------------------- |
| TypeScript         | JavaScript with development-time type checking                              |
| Runtime validation | Checking actual request values before using them                            |
| Middleware         | A function Express runs while processing a request                          |
| async/await        | Waiting for network or database results without blocking unrelated requests |
| Prisma model       | A definition that maps application fields to a database table               |
| Migration          | Versioned SQL that creates or changes database tables                       |
| Transaction        | Database operations that succeed or roll back together                      |
| gRPC client        | Code that invokes a method on another service                               |
| Idempotency key    | A caller-supplied key that makes payment retries reuse the original record  |
| Outbox             | A database record of a notification that still needs delivery               |

## Demonstrate independence

The default compose.yml connects to real Identity and Group using configurable addresses. Expense verifies Identity signatures and forwards the caller token to Group and Identity gRPC methods. compose.fake.yml remains available for isolated development.

## Be accurate about the remaining integration gaps

- Expense uses the shared Identity and Group proto files with a service-local access adapter. Live cross-service acceptance testing requires running Identity, Group and their infrastructure.
- Group GetFinancialAccess checks the primary database. Current and recorded former members can read financial history; writes require current membership and a non-disbanded group. Membership history is backfilled for current members and retained by an insert trigger. Memberships deleted before this migration require an independently verified history import.
- Suggested payments minimize transfer count for up to 20 nonzero member balances. A deterministic fallback settles larger ledgers without the minimum-count guarantee. The limit bounds memory and CPU use and matches the PDF's default group size.
- Production notifications use a separate short-lived, audience-bound service JWT, pinned public keys in Group and a stable outbox event ID. Group atomically saves event receipts and in-app notifications, so retries and lost acknowledgements do not duplicate delivery. Delivery survives process restarts and user token expiry. Without service credentials, isolated development retains the session-based fallback. Service notifications guarantee in-app delivery; email remains best effort for existing user-session notification methods.
- JWKS public keys are cached in process and in Valkey under jwks:public for one hour. The cache includes the source URL and fetch timestamp. A process can restart and verify using fresh persisted keys while Identity is unavailable. Unknown keys refresh subject to jose's two-second fetch cooldown. Cache failures fall back to the trusted Identity endpoint. Only trusted service roles may write the public-key cache.
- The two local fixtures and dev Compose credentials are test-only. Production requires real role credentials, TLS certificates and Identity keys.
- JWT suspension or logout does not immediately revoke an already-issued access token. Its expiration limits that window.
- The standalone image runs TypeScript directly on Node 24. Production Compose adds a read-only filesystem, resource limits and readiness healthchecks. Real-service, database, concurrency, restart and backup-restore acceptance checks are automated. Actual production infrastructure, certificates, secrets, ingress and monitoring still need deployment-specific validation.

## What to say

I built Expense as an independent service with its own data schema. It consumes Identity and Group APIs through defined contracts. Its money functions use integer cents, its writes use transactions, and settlement retries are protected by a database uniqueness constraint. Automated tests exercise calculations and an HTTP-to-gRPC-to-PostgreSQL workflow.
