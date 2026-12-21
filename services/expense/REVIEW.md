# Explain Expense Service in your review

## The request journey

1. server.ts starts HTTP on 4005 and gRPC health on 5005. Each process owns only the Expense schema.
2. app.ts assigns a request ID and parses JSON.
3. expense-api.ts verifies the token through the Access adapter.
4. access.ts uses jose to verify RS256 tokens against Identity's public JWKS. It calls Group over gRPC to check membership. The caller's bearer token is forwarded in gRPC metadata and each call has a two-second deadline.
5. The domain functions validate amounts and calculate splits. They have no network or database dependency.
6. Prisma saves the expense and its splits in a database transaction. A group-level PostgreSQL advisory lock serializes ledger writes for the same group.
7. PostgreSQL returns the record. The HTTP layer converts BigInt cents to safe JSON numbers.
8. Balances are computed from active expenses and settlements, with a one-minute Valkey read cache. Writes invalidate that cache. Authorization always runs before reading the cache.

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

Run the development stack using compose.yml. Fake Identity and Group implement the PDF's real gRPC methods, and the fake Identity publishes public keys and signs development tokens. Expense still verifies signatures and makes real gRPC network calls. Switch the address configuration to use the other laptops without editing business logic.

## Be accurate about the remaining integration gaps

- Production shared auth/rules packages and shared proto files are still absent. Expense uses service-local adapters and consumer proto snapshots copied from the PDF. Reconcile these with M1 and M2 before integration.
- Current members can use the APIs. Historical financial access and disbanded-group write restrictions require additional Group contracts. The API denies former members until those contracts are available.
- Suggested payments minimize transfer count for up to 20 nonzero member balances. A deterministic fallback settles larger ledgers without the minimum-count guarantee. The limit bounds memory and CPU use and matches the PDF's default group size.
- Notifications retry automatically every five seconds while the author has a verified, unexpired session. Failed attempts use exponential backoff, capped at five minutes. PostgreSQL row locks prevent simultaneous delivery by multiple workers. Tokens stay only in memory. Following a restart or token expiry, pending notifications need the author to authenticate again until the team defines service authentication. Delivery can still repeat after a crash between sending and marking sent, so receiver-side deduplication remains a shared contract question.
- JWKS public keys are cached in process and in Valkey under jwks:public for one hour. The cache includes the source URL and fetch timestamp. A process can restart and verify using fresh persisted keys while Identity is unavailable. Unknown keys refresh subject to jose's two-second fetch cooldown. Cache failures fall back to the trusted Identity endpoint. Only trusted service roles may write the public-key cache.
- Cached balances can briefly lag concurrent writes, bounded by their one-minute TTL. Financial writes never use cached balances.
- The two local fixtures and dev Compose credentials are test-only. Production requires real role credentials, TLS certificates and Identity keys.
- JWT suspension or logout does not immediately revoke an already-issued access token. Its expiration limits that window.
- The standalone image runs TypeScript directly on Node 24. Type checking is enforced separately. Deployment hardening and cross-laptop acceptance testing remain separate tasks.

## What to say

I built Expense as an independent service with its own data schema. It consumes Identity and Group APIs through defined contracts. Its money functions use integer cents, its writes use transactions, and settlement retries are protected by a database uniqueness constraint. Automated tests exercise calculations and an HTTP-to-gRPC-to-PostgreSQL workflow.
