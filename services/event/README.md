# event-service (M2)

Ports: HTTP **4004**, gRPC **5004**. Schema: `"event"`.

## Task M2-SH-01 deliverables

- `prisma/schema.prisma` and `prisma/migrations/202612210001_initial/migration.sql` — 3 tables (`events`, `rsvps`, `reminders`) matching `docs/database/template.sql`.
- `contracts/openapi-event.yaml` — OpenAPI 3.0.3 draft covering all event, RSVP, and call-the-group routes from spec section 8.
- `.env.example` — exact variable names from spec section 5 (no secrets).

HTTP and gRPC server code starts in task **M2-EVT-02** once M1 and M3 review this contract task.
