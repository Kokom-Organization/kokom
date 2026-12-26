# Expense integration status

The original requests in this document have been implemented. This replaces the
earlier proposal that described current-member-only access and session-bound retries.

| Original dependency                            | Current implementation                                                                                   |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Disbanded group state and former-member access | Shared Group `GetFinancialAccess` RPC, primary-database checks and retained financial membership history |
| Background service authentication              | Separate Expense service signing key and narrowly scoped Group `NotifyExpense` authorization             |
| Notification deduplication                     | Stable outbox event IDs and atomic Group notification receipts                                           |
| Identity and Group contract snapshots          | Shared contracts in `proto/`, verified with real services                                                |
| Rules and authentication interfaces            | Shared auth verification and real Identity effective rules                                               |

Current members of active groups can write when expenses are enabled. Recorded
former members can read financial history but cannot add expenses or repayments.
Background notification delivery survives logout, token expiry and worker restart.

See [PRODUCTION.md](PRODUCTION.md) for migration order, credentials and the
remaining deployment inputs, [RELEASE-STATUS.md](RELEASE-STATUS.md) for backend
acceptance, and [M3 status](../../docs/M3-STATUS.md) for the frontend and demo.
