# Expense database

schema.prisma describes four tables owned by Expense. @map translates TypeScript-style names such as totalCents to SQL names such as total_cents. BigInt stores integer cents. User and group IDs are text, without foreign keys into other services.

Prisma CLI and Client are pinned to 6.19.0 to fit the project's TypeScript 5.6 setup. The migration contains additional SQL checks that Prisma models cannot express. Split sums must still be validated inside the application transaction.

Copy ../.env.example to ../.env and replace the credentials with the Expense database role. Never use another service's credentials. Run these from the repository root.

```powershell
pnpm --filter @kokom/expense db:validate
pnpm --filter @kokom/expense db:generate
pnpm --filter @kokom/expense db:deploy
```

db:validate checks the model definition. db:generate creates the Prisma database client. db:deploy applies committed migrations to the database named by DATABASE_URL. It does not seed data. The runtime server does not use the database yet.

Use db:migrate for future development migrations, with a local development database and the required shadow-database permissions. Review generated SQL before deployment.

The first migration implements the PDF's four-table baseline. A second migration adds settlement idempotency fields and a notification outbox. Persistence of original percentage inputs remains a follow-up change. PostgreSQL timestamps use timezone-aware columns. Prisma updates updated_at on writes, while raw SQL writers must maintain it themselves.
