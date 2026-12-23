# event-service (M2)

Ports: HTTP **4004**, gRPC **5004** (standard health check only in v1). PostgreSQL schema: `"event"`.

## Status

- **`M2-SH-01`** — Schema (`events`, `rsvps`, `reminders`), migration (including partial unsent-reminders index), and OpenAPI draft merged.
- **`M2-EVT-02`** — Complete: all 8 HTTP routes, RSVPs with counts & filtering, BullMQ delayed reminders (`event-reminders` queue), downward gRPC calls (`identity-service`, `group-service`, `call-service`), real `@kokom/auth-verify` & `@kokom/rules`, Valkey `rules.updated` pub/sub invalidation, gRPC health server, Dockerfile, dev seed, unit/API/reminder/DB tests, and CI.

## HTTP routes implemented (`8 / 8` + `/health`)

- `GET /health` (public)
- `POST /api/groups/:id/events`, `GET /api/groups/:id/events`
- `GET /api/events/:id`, `PATCH /api/events/:id`, `POST /api/events/:id/cancel`
- `PUT /api/events/:id/rsvp`, `GET /api/events/:id/rsvps` (`?status=YES|NO|MAYBE`)
- `POST /api/events/:id/call` (calls `call-service.StartGroupCall`)

## Commands (run from repo root)

```bash
pnpm --filter @kokom/event dev
pnpm --filter @kokom/event typecheck
pnpm --filter @kokom/event lint
pnpm --filter @kokom/event test
pnpm --filter @kokom/event test:db   # requires PostgreSQL & Valkey
pnpm --filter @kokom/event db:validate
pnpm --filter @kokom/event db:generate
pnpm --filter @kokom/event db:deploy
pnpm --filter @kokom/event db:seed     # dev only; refuses production
```

## Notes for M3 & M4

- `contracts/call.proto` is a verbatim consumer snapshot of Kokom v0.3 Section 7; switch `src/clients/call.client.ts` to `proto/call/v1/call.proto` (and copy it in `Dockerfile`) once M3 merges it.
- Reminder bearer tokens are kept strictly in memory (never written to PostgreSQL or Valkey), matching M3's `expense-service` notification pattern.
- **Docker**: Multi-stage `node:24-alpine` image (`USER node`, OpenSSL for Prisma), exposes `4004` & `5004`, single start command `node src/main.ts`.
- **TLS env vars (production)**: `GRPC_TLS_ENABLED=true`, `GRPC_KEY_FILE`, `GRPC_CERT_FILE`, `GRPC_CA_FILE`, `AUTH_ALLOW_TEST_KEY=false`.
- **Host sizing targets (Section 17.1 #12)**: 5,000 users / 500 calls target; reminder jobs run asynchronously on BullMQ (`event-reminders` queue on Valkey).
- **Owner (Section 17.1 #13)**: **M2**.
