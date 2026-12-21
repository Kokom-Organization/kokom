# Expense service learning milestones

Run all current domain tests from the repository root.

```powershell
pnpm --filter @kokom/expense test
```

The GitHub workflow at .github/workflows/expense-tests.yml runs the same package test script using npm test on Node 24. These tests have no installed dependencies. They run on each pushed branch and on pull requests into develop or main. GitHub also permits a manual run after the workflow is available on the default branch. Push and pull-request events can both run tests for the same commit.

CI currently covers domain unit tests only. Passing means the calculation tests passed. It does not yet verify TypeScript types, formatting, databases, HTTP or gRPC integration. Add those checks as their tooling and implementations are introduced.

## Commit practice

Commit after a coherent feature or fix passes its tests and you can explain its files. Include the tests with the implementation. Good future boundaries are settlement calculations, request validation and the HTTP health endpoint.

The existing uncommitted work has three useful boundaries.

1. Database review documentation in docs/database. Suggested message is docs(db): add shared schema template and product decisions.
2. Expense domain implementation and tests in services/expense. Suggested message is feat(expense): add split calculations and expense balances.
3. CI workflow and this guide. Suggested message is ci(expense): run unit tests on pushes and pull requests.

Use a feature branch and open a pull request into develop. Review the staged diff before every commit. Include test commands and results in the pull request. Passing CI becomes a merge requirement only if a repository administrator enables a branch rule requiring the Expense unit tests check.
