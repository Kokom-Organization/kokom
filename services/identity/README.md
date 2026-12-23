# Identity service

Implements `kokom.identity.v1.IdentityService` (gRPC `:5001`) and Identity HTTP routes (`:4001`),
aligned with `services/expense` (`@kokom/expense`) contracts so both services work together with
zero conflicts.

## Quick start (local)

From the repository root:

```powershell
pnpm --filter @kokom/identity build
pnpm --filter @kokom/identity test
pnpm --filter @kokom/identity dev
```

When `DATABASE_URL` is set, Identity connects to PostgreSQL (`?schema=identity`) via Prisma
`6.19.0` and persists users, refresh tokens, signing keys, rules, rule history, reports and audit
logs. Without `DATABASE_URL` in development, it starts with an in-memory repository seeded with
the Section 9 default global rules so JWKS, auth and gRPC flows can still be tested immediately.

For a full isolated dev stack (PostgreSQL + Valkey + migrations + Identity):

```powershell
docker compose -p kokom-identity-dev -f services/identity/compose.yml up --build -d
```

Database commands:

```powershell
pnpm --filter @kokom/identity db:generate
pnpm --filter @kokom/identity db:deploy
pnpm --filter @kokom/identity db:seed
```

## Public key sharing & integration with Expense (`M3`)

On first start Identity generates a 2048-bit RSA key pair under `KEY_DIR` (`identity-private.pem`)
atomically and keeps the private key strictly inside this process. It publishes only the public key
(with `kid` and `alg: "RS256"`) at:

- HTTP: `GET http://<host>:4001/.well-known/jwks.json` (used by `IDENTITY_JWKS_URL`)
- gRPC: `kokom.identity.v1.IdentityService/GetPublicKeys` on `<host>:5001` (no token required)

Issued access tokens match `services/expense/src/integrations/access.ts`:

- Header: `{ alg: "RS256", kid }`
- Claims: `iss: "kokom-identity"`, `sub: <userUuid>`, `role: "USER" | "ADMIN"`, `region`, `org`, `iat`, `exp`

gRPC uses `keepCase: false, defaults: true, arrays: true` and supports `GRPC_TLS_ENABLED=true` with
`GRPC_KEY_FILE` and `GRPC_CERT_FILE` (same as Expense). `GetEffectiveRules` returns JSON-encoded
values (`"feature.expenses": "true"`).

## Realtime rules push (`/ws/rules`)

Socket.IO is attached at path `/ws/rules` on HTTP port `4001`. Clients pass
`auth: { accessToken }` (or `Authorization: Bearer <token>`) during the handshake and receive
`rules.updated` events (`{ key, scope, scopeValue, updatedAt }`) whenever an admin updates a rule
locally or via the Valkey `rules.updated` pub/sub channel.

## Pending contract items

- `DELETE /api/admin/users/:id` suspends the user, revokes refresh tokens, invalidates cache and
  logs an audit entry until the `DELETED` status schema amendment is approved.
- Password hashing uses Node's built-in `crypto.scrypt` (salted, timing-safe) to avoid extra native
  build dependencies across Windows and Alpine.
- Both `identity` and `expense` use Prisma `6.19.0` with default client output; when switching
  between services on the same machine, run `pnpm --filter @kokom/<service> db:generate` (CI and
  Docker isolate each service's `node_modules`).
