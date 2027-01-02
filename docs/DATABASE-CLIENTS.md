# Service database clients

Each service generates its Prisma client into its own `generated/client` directory. Source files, seeds and database tests import `#prisma`; each service's `package.json` resolves that name to its own generated client. Keep `@prisma/client` installed for Prisma's runtime, but use the local alias for the generated application models.

This fixes missing-model errors during workspace typechecks: with the default shared output, generating Group's client could overwrite Event's client, and vice versa. The change affects generated code only. Database schemas, tables, migrations, credentials and M1/M2/M3 ownership remain unchanged.

`pnpm typecheck` generates the necessary clients before checking the services. Service `build`, `test` and `dev` scripts also generate their own clients. `pnpm test:prisma-clients` generates all six clients concurrently, then verifies that each retains its own model definitions and working runtime imports without connecting to a database.

Generated clients are ignored by Git, Prettier and the Docker build context. Docker regenerates them inside each Linux image, avoiding accidental inclusion of Windows engine binaries.
