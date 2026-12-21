# Expense service learning milestones

Independent improvements include persisted public-key caching, session-authorized notification retries and minimum-transfer suggestions for up to 20 nonzero balances. Notification migration 202612210003 must be applied before starting the updated server. See REVIEW.md for the remaining service-authentication and shared-contract gaps.

## Run the working development service

From the repository root, run docker compose -p kokom-expense-dev -f services/expense/compose.yml up --build -d. This creates independent development PostgreSQL, Valkey, fake Identity/Group services, runs migrations and starts Expense. Use docker compose -p kokom-expense-dev -f services/expense/compose.yml logs fakes to read the development tokens. Restarting fakes changes their signing key, so obtain new tokens after a restart.

Open http://localhost:4005/health. Use the Alice or Bob bearer token from the fake service logs for API requests. The fixed group ID is 00000000-0000-4000-8000-000000000010. Alice is 00000000-0000-4000-8000-000000000001 and Bob is 00000000-0000-4000-8000-000000000002.

POST /api/groups/00000000-0000-4000-8000-000000000010/expenses accepts this JSON.

```json
{
  "paidBy": "00000000-0000-4000-8000-000000000001",
  "description": "Dinner",
  "totalCents": 10000,
  "splitMode": "EQUAL",
  "participantIds": ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"]
}
```

The service-local API contract is openapi.json. Read REVIEW.md for the request journey and remaining integration limitations. Stop the development stack with docker compose -p kokom-expense-dev -f services/expense/compose.yml down. This keeps its database volume.

For local Node development, configure .env from .env.example, run db:generate and db:deploy, start pnpm --filter @kokom/expense fakes in another terminal, and set AUTH_ALLOW_TEST_KEY=true for that local setup. Then run pnpm --filter @kokom/expense dev.

Install workspace dependencies with pnpm 9.15.0, then run tests from the repository root.

```powershell
pnpm --filter @kokom/expense test
```

The GitHub workflow at .github/workflows/expense-tests.yml installs dependencies from the frozen lockfile, checks TypeScript and runs the package test script on Node 24. Tests run on each pushed branch and on pull requests into develop or main. Push and pull-request events can both run tests for the same commit.

CI covers domain tests, the HTTP health endpoint, TypeScript checking and PostgreSQL migration and persistence tests. See prisma/README.md for database setup. Formatting and gRPC integration checks remain to be added.

Start the server with pnpm --filter @kokom/expense dev and open http://localhost:4005/health. Stop it with Ctrl+C. The health endpoint reports process availability only, without checking database or gRPC dependencies. app.ts creates Express routes. server.ts starts the network listener and handles shutdown. Tests create an app on an automatically assigned local port so they do not conflict with your development server.

## Commit practice

Commit after a coherent feature or fix passes its tests and you can explain its files. Include the tests with the implementation. Good future boundaries are settlement calculations, request validation and the HTTP health endpoint.

The existing uncommitted work has three useful boundaries.

1. Database review documentation in docs/database. Suggested message is docs(db): add shared schema template and product decisions.
2. Expense domain implementation and tests in services/expense. Suggested message is feat(expense): add split calculations and expense balances.
3. CI workflow and this guide. Suggested message is ci(expense): run unit tests on pushes and pull requests.

Use a feature branch and open a pull request into develop. Review the staged diff before every commit. Include test commands and results in the pull request. Passing CI becomes a merge requirement only if a repository administrator enables a branch rule requiring the Expense unit tests check.
