# Expense release and operations

The implementation includes the real Group and Identity contracts, primary-database financial authorization, service-authenticated notification retries, receiver deduplication, readiness checks, protected Prometheus metrics and isolated acceptance tests. Production deployment still requires your infrastructure, certificates, secrets, ingress and an agreed load target. A passing local test is not a production capacity certification.

## Financial access policy

Current and recorded former members can read the group's financial history, including balances and settlements. Only current members of a non-disbanded group can write, with `feature.expenses` enabled. Settlement senders must match the authenticated caller. Group's `GetFinancialAccess` RPC binds the request to the verified caller and bypasses its membership cache.

Deploy Group migration `202612250001_financial_access_notifications` before the updated Expense service. It backfills current members and retains future membership history with a database insert trigger. Previously deleted memberships cannot be recovered from current records; import only independently verified legacy membership history before enabling former-member access for those users. Group records must be retained while financial history is needed.

Authorization is checked against Group before accepting an operation. There is no distributed transaction between Group membership changes and Expense ledger commits. An operation already authorized can finish while a membership change is occurring. Balances are read directly from a repeatable-read ledger snapshot to avoid cache invalidation races.

## Notification identity and delivery

Expense uses a separate RSA service key, not an Identity user key. Configure `EXPENSE_SERVICE_PRIVATE_KEY_FILE` on Expense and comma-separated `EXPENSE_SERVICE_PUBLIC_KEY_FILES` on Group. Keep the private key in a secret manager; mount it read-only for the image's UID 1000. Group needs only SPKI public keys. Never use this service credential as a user or admin identity.

The shared auth package uses [jose JWT verification](https://github.com/panva/jose/blob/main/docs/jwt/verify/interfaces/JWTVerifyOptions.md) with a pinned signing algorithm, issuer, subject, audience, scope, expiration and maximum token age. Tokens last 60 seconds and are accepted only by `NotifyExpense`. Rotate by adding the next public key to Group, switching the Expense private key, then removing the retired public key after all old tokens expire.

The ledger transaction writes an outbox row. Workers send its stable UUID, group, author and message. Group atomically writes an event receipt and in-app notifications. Replaying the same event returns its prior result; changing its content returns a conflict. This survives user logout, token expiry, worker restarts and lost acknowledgements. Group events deliver in-app notifications; email for this service path is not promised. The older user-session `NotifyMembers` method retains best-effort email.

Do not purge event receipts while an outbox event can still be replayed. Do not delete unsent outbox rows to clear an alert. After fixing an outage or credentials, allow automatic retries; the delay is capped at five minutes. For an urgent, verified replay, set only the affected row's `next_attempt_at` to now. Reuse its existing ID.

## Production deployment

1. Build and scan immutable Identity, Group and Expense images. Use `compose.production.yml` with an Expense image digest. It runs as the image's unprivileged user with a read-only filesystem, dropped capabilities, resource limits and a readiness healthcheck.
2. Use separate database schemas and runtime roles. `ops/provision-roles.sql` provisions a new Expense schema with distinct migration, runtime and backup roles. Supply its psql password variables from your secret manager. For an existing schema, review ownership transfer separately. Run migrations as `expense_migrator`, then `ops/post-migration-grants.sql`. Use only `expense_app` in the running service. Do not deploy with Compose's local test superuser credentials.
3. Back up first. Deploy Group's additive migration and code, then Expense's migrations, including `202612250001_outbox_pending_index`, using the migration role. Run `prisma migrate deploy` from the built image in a one-off job with read-write temporary storage. Do not run migrations with the restricted runtime role or during every application startup.
4. Provision TLS certificates and trust roots. Expense presents its client certificate to Group's TLS endpoint. Its configured certificate also serves Expense's gRPC health listener, so provision the appropriate server/client usages and DNS names. Configure HTTPS for Identity JWKS, `rediss://` for Valkey and verified PostgreSQL TLS according to your database provider. Protect the trusted public-key cache from writes by untrusted roles.
5. Set every required variable in `compose.production.yml`, including a random `METRICS_TOKEN` of at least 32 characters. Production startup rejects missing service credentials, test keys, plaintext JWKS and plaintext Valkey. Mount secrets; never add private keys or production environment files to Git.
6. Put HTTP behind the deployment's HTTPS gateway with authentication-aware rate limits, bounded request sizes and private service networking. The template publishes HTTP only on loopback for a host gateway. For a containerized gateway, attach it to the same private network. Do not expose databases, Valkey, metrics or gRPC publicly. This repository does not configure your external gateway or certificate authority.
7. Start the candidate and require `/ready` = 200 before routing traffic. During shutdown it returns 503; allow the load balancer to drain requests. Preserve the 20-second container stop grace period. Validate TLS and hostnames from the actual deployment network before switching traffic.

Access tokens retain their normal expiration-based validity after logout; refresh-token revocation prevents renewal. If immediate access-token revocation is a product requirement, it needs an Identity-wide policy and implementation across every consuming service.

## Monitoring

`/health` is liveness. `/ready` checks PostgreSQL, Valkey, Identity keys and both gRPC health services; a failed dependency returns 503. A failed readiness check does not itself restart the container. Configure your load balancer/orchestrator to remove unready instances.

Scrape `/metrics` over the private network using `Authorization: Bearer <METRICS_TOKEN>`. It exposes readiness, HTTP response counts, aggregate request duration, pending notifications and oldest pending notification age. `ops/alerts.yml` contains Prometheus rules for availability, server errors and backlog. Connect those rules to your actual alert receiver. Request logs include request IDs; notification logs include event IDs and retry counts, without bearer tokens.

For a backlog, check Group readiness, trusted service public keys, database connectivity and `notification_retry` / `notification_worker_failed` logs. Treat repeated event-content conflicts as an incident; investigate the source instead of assigning new IDs blindly.

## Backup and recovery

Use provider-managed point-in-time recovery plus scheduled encrypted backups. Agree recovery objectives and retention with the operator; store backups outside the application host with separate access. Back up both Expense and Group: financial membership history and notification receipts are in Group.

For a logical backup, run `pg_dump --format=custom --no-owner --no-acl --schema=expense` with the backup role and a provider-approved TLS connection. Back up the Group schema under its own backup role. Supply URLs through the secret manager, not command history. Preserve consistent checkpoints across the services when using these backups for disaster recovery.

Restore into fresh databases with `pg_restore --exit-on-error --no-owner --no-acl`, then apply reviewed ownership and grants. Verify migrations, ledger totals, settlement idempotency keys, membership history, outbox state and receiver receipts. Run the acceptance checks against the restored environment before routing traffic. Keep the old deployment stopped during restore so two environments cannot write divergent ledgers.

Migrations in this change are additive. For an application rollback, retain the new tables and trigger and restore the previous image only after checking contract compatibility. Restoring an older database is a disaster-recovery action that can discard newer financial writes; it is not the normal rollback procedure.

## Reproduce acceptance checks

From the repository root in PowerShell:

```powershell
$env:EXPENSE_KEYS_DIR = "$env:TEMP/kokom-expense-acceptance-keys"
node services/expense/scripts/service-keys.mjs $env:EXPENSE_KEYS_DIR
docker compose -p kokom-expense-acceptance -f services/expense/compose.acceptance.yml up --build -d
$env:ACCEPTANCE_LOAD = '1'
$env:ACCEPTANCE_FAULTS = '1'
node services/expense/scripts/acceptance.mjs
docker compose -p kokom-expense-acceptance -f services/expense/compose.acceptance.yml stop expense
docker compose -p kokom-expense-acceptance -f services/expense/compose.acceptance.yml run --rm --no-deps expense npm run test:db
docker compose -p kokom-expense-acceptance -f services/expense/compose.acceptance.yml exec -T -e VALKEY_TEST_URL=redis://valkey:6379 group npm run test:db
node services/expense/ops/verify-backup.mjs
docker compose -p kokom-expense-acceptance -f services/expense/compose.acceptance.yml start expense
```

On Linux, the mounted development private key must be readable by container UID 1000; use the ownership step in `.github/workflows/expense-acceptance.yml`. Existing key files are never overwritten by the generator. Tests create uniquely named accounts and groups and retain their audit records in the isolated acceptance database. Stop the stack with `down`; volumes are retained.

The workflow runs real lifecycle, local load, dependency outage recovery, worker restart, replay deduplication, database constraints and backup restoration. The local load sample is 200 balance reads with concurrency 10. Before release, repeat with representative ledger sizes, the agreed concurrency and deployment resources; record the target and measured latency/error rates. Configure the production backup schedule, alert receiver and secret rotation outside this repository.
