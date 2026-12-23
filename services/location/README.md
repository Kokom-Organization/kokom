# Location service (`M1-LOC-02`)

Implements live location sharing, one-time pins, expiry cleanup, and Socket.IO live fan-out on
HTTP `:4002`, WebSocket `/ws/location?groupId=<uuid>`, and gRPC health `:5002`.

## Quick start

```powershell
pnpm --filter @kokom/location build
pnpm --filter @kokom/location test
pnpm --filter @kokom/location dev
```

Uses:

- `@kokom/auth-verify` (JWKS cached in memory + Valkey `jwks:public`)
- `@kokom/rules` (`feature.location`, Valkey `rules.updated` pub/sub invalidation)
- `@kokom/grpc` (`GroupService/IsMember` + standard gRPC health server)
- Valkey channel `location:{groupId}` for cross-replica Socket.IO fan-out

Without `DATABASE_URL` in development, it starts with an in-memory repository for quick local
testing. With `DATABASE_URL`, it persists to PostgreSQL (`?schema=location`) via Prisma `6.19.0`.
