# Location service (M1-SH-01 schema & contracts)

Owns live location sharing and one-time pins on HTTP `:4002` and gRPC `:5002` (standard gRPC
health service only in v1 — no business RPCs).

## Included in M1-SH-01

- `prisma/schema.prisma` & `prisma/migrations/202612220001_initial/migration.sql` (`location_shares`, `pins`)
- `contracts/openapi-location.yaml` (draft OpenAPI section for `openapi/openapi.yaml`)
- `.env.example` with contract environment variables

Service implementation continues in `M1-LOC-02`.
