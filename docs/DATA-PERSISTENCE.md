# Account and group persistence

The three-laptop app at `http://localhost:5173` uses Identity on M1 (`10.162.244.48:4001`) and Group on M2 (`10.162.244.125:4003`). Accounts belong in M1 PostgreSQL; groups and memberships belong in M2 PostgreSQL. The local preview at port 5174 uses a separate local database. Accounts in those environments are independent.

Browser login now uses local storage, so closing a tab or restarting the browser preserves the session until logout or refresh-token expiry. Existing tab sessions migrate automatically. This stores login tokens only; account and group records are saved by their backend services in PostgreSQL.

Identity previously started with an in-memory repository when `DATABASE_URL` was missing. That could allow the same email to register again after a service restart because the previous account was never saved in PostgreSQL. Identity now refuses to start without `DATABASE_URL`; it never silently substitutes temporary account storage. The in-memory repository remains available only to tests that explicitly construct it.

## On M1

Update the code. Set `DATABASE_URL` in `services/identity/.env` to M1's existing PostgreSQL database, with `?schema=identity`. Use your actual database credentials, not a placeholder. From the repository root:

```powershell
pnpm --filter @kokom/identity db:deploy
pnpm --filter @kokom/identity dev
```

Confirm the startup log says `Connected to PostgreSQL`. Keep the same database and signing-key directory across restarts. A missing database URL now stops startup with a configuration error.

## On M2

Keep `DATABASE_URL` in `services/group/.env` pointing at M2's existing PostgreSQL database, with `?schema=group`:

```powershell
pnpm --filter @kokom/group db:deploy
pnpm --filter @kokom/group dev
```

Group already uses PostgreSQL for groups and memberships. Keep the database's Docker volume if PostgreSQL runs in Docker. Normal service or container restarts retain named volumes; `docker compose down -v` deletes them. Do not reset or reseed a database to troubleshoot a login failure.

## Verify

1. Ensure M1 and M2 are reachable from M3 and keep their services running.
2. Log in at the same address/environment used to create the account. A network timeout requires restoring service connectivity, not registering another account.
3. Join a group, close/reopen the browser, and check that the same account still lists that group.
4. Restart Identity and Group without deleting their databases, then log in and check the group again.
5. Registering the exact same email in the same database must return `409 CONFLICT`.

Data from a previous in-memory process cannot be recovered after that process exits. Data in an older PostgreSQL instance or volume must be recovered from that instance/volume or its backup. Recreating the same email produces a different user ID; it does not automatically recover memberships belonging to the earlier ID.

During investigation, M1 and M2's configured LAN addresses timed out from M3. Their database contents and running configurations could not be verified remotely. The local shared PostgreSQL has a named persistent volume and retained account, group and membership rows; it is separate from those laptops' databases.
