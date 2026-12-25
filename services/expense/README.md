# Expense service learning milestones

Expense includes persisted public-key caching, service-authenticated durable notifications with Group-side deduplication, financial access rules, readiness checks and protected metrics. See [PRODUCTION.md](PRODUCTION.md) for deployment, migrations, monitoring and recovery.

## Run with real Identity and Group

Expense now consumes the shared `proto/identity/v1/identity.proto` and `proto/group/v1/group.proto` contracts. Its default Compose stack uses real Identity and Group services; test keys are disabled.

1. Start real Identity (HTTP 4001, gRPC 5001) and Group (gRPC 5003), with their databases migrated. See `services/identity/README.md` and `services/group/README.md` for their configuration. Group must trust the same Identity JWKS as Expense.
2. Start Expense from the repository root:

   ```powershell
   docker compose -p kokom-expense-dev -f services/expense/compose.yml up --build -d --remove-orphans
   ```

   The default addresses use `host.docker.internal` to reach services on this computer. For services on other computers, set `IDENTITY_JWKS_URL`, `IDENTITY_GRPC_ADDR` and `GROUP_GRPC_ADDR` in the shell before running Compose. The Expense PostgreSQL and Valkey volumes remain independent.

3. Sign up or log in through real Identity. Use its access token for Expense requests. Create a real group and add participants using Group; use those returned user and group IDs. The old fake tokens and fixed IDs do not work with real services.
4. Open `http://localhost:4005/health`. This checks Expense availability only. Verify authenticated integration with:

   ```powershell
   $env:ACCESS_TOKEN = '<Identity access token>'
   $env:GROUP_ID = '<real group ID>'
   $env:PAYER_ID = '<real payer user ID>'
   $env:PARTICIPANT_IDS = '<member ID>,<other member ID>'
   pnpm --filter @kokom/expense smoke
   ```

   The smoke check creates a one-unit expense, reads it and its balances, then deletes it. The caller must be a member and `feature.expenses` must be enabled. Expense notifications are delivered through real Group.

For local Node development, configure `.env` from `.env.example`, run `db:generate` and `db:deploy`, then `pnpm --filter @kokom/expense dev`. The example already points to real services on localhost and disables test keys.

## Isolated fake development stack

To explicitly use fake dependencies instead, run `docker compose -p kokom-expense-fake -f services/expense/compose.fake.yml up --build -d`. This is a separate database volume. Do not run it alongside the real Expense stack on the same ports. Read its `fakes` logs for test tokens. Automated isolated tests also keep using fakes.

Run `pnpm --filter @kokom/expense test:services` after installing the full workspace to verify the Expense adapter against real Identity and Group logic over HTTP/gRPC, using in-memory repositories without Docker. This covers Identity login, JWKS verification, feature rules, Group membership, participant checks and notifications.

Install workspace dependencies with pnpm 9.15.0, then run tests from the repository root.

```powershell
pnpm --filter @kokom/expense test
```

The GitHub workflow at .github/workflows/expense-tests.yml installs dependencies from the frozen lockfile, checks TypeScript and runs the package test script on Node 24. Tests run on each pushed branch and on pull requests into develop or main. Push and pull-request events can both run tests for the same commit.

CI covers domain tests, the HTTP health endpoint, TypeScript checking and PostgreSQL migration and persistence tests. See prisma/README.md for database setup. Formatting and gRPC integration checks remain to be added.

Start the server with pnpm --filter @kokom/expense dev and open http://localhost:4005/health. Stop it with Ctrl+C. The `/health` endpoint reports process availability. `/ready` checks PostgreSQL, Valkey, Identity JWKS and Identity/Group gRPC health; it returns 503 during dependency failures or shutdown. app.ts creates Express routes. server.ts starts the network listener and handles shutdown. Tests create an app on an automatically assigned local port so they do not conflict with your development server.

## Commit practice

Commit after a coherent feature or fix passes its tests and you can explain its files. Include the tests with the implementation. Good future boundaries are settlement calculations, request validation and the HTTP health endpoint.

The existing uncommitted work has three useful boundaries.

1. Database review documentation in docs/database. Suggested message is docs(db): add shared schema template and product decisions.
2. Expense domain implementation and tests in services/expense. Suggested message is feat(expense): add split calculations and expense balances.
3. CI workflow and this guide. Suggested message is ci(expense): run unit tests on pushes and pull requests.

Use a feature branch and open a pull request into develop. Review the staged diff before every commit. Include test commands and results in the pull request. Passing CI becomes a merge requirement only if a repository administrator enables a branch rule requiring the Expense unit tests check.
