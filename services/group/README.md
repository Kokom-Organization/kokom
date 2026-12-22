# group-service (M2)

Ports: HTTP **4003**, gRPC **5003**. Schema: `"group"`.

## Task M2-SH-01 deliverables

- `prisma/schema.prisma` and `prisma/migrations/202612210001_initial/migration.sql` — 5 tables (`groups`, `memberships`, `invites`, `notifications`, `photos`) matching `docs/database/template.sql`.
- `contracts/group.proto` — `kokom.group.v1.GroupService` contract draft matching spec section 7.
- `contracts/openapi-group.yaml` — OpenAPI 3.0.3 draft covering all group, member, invite, notification, photo, and admin routes from spec section 8.
- `.env.example` — exact variable names from spec section 5 (no secrets).

HTTP and gRPC server code starts in task **M2-GRP-02** / **M2-GRP-03** once M1 and M3 review this contract task.
