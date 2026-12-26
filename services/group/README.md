# group-service (M2)

Ports: HTTP **4003**, gRPC **5003**. PostgreSQL schema: `"group"`.

## Status

- **`M2-SH-01`** — Schema, migration, OpenAPI draft, and shared `proto/group/v1/group.proto` merged.
- **`M2-GRP-02`** — Core service complete: groups, memberships, invites, atomic join transaction (`SELECT ... FOR UPDATE` with age & size rules), leave/remove/transfer ownership, admin list/disband, in-app notifications, email via Nodemailer, gRPC `GroupService` (`IsMember`, `ListMembers`, `NotifyMembers` + gRPC health), Valkey cache & `rules.updated` pub/sub invalidation, real `@kokom/auth-verify` & `@kokom/rules`, Dockerfile, dev seed, unit/API/gRPC/concurrency tests, and GitHub Actions CI.
- **`M2-GRP-03`** — Photo albums complete: all 5 HTTP routes (`upload-url`, confirm, list, `download-url`, delete), S3-compatible presigned URLs, `feature.images`, `media.maxImageBytes` (10 MB) and atomic `media.maxGroupStorageBytes` (1 GB) quota checks, `file-type` magic-byte verification, `sharp` EXIF/GPS stripping + 400px WebP thumbnails, and BullMQ `photo-thumbnails` worker.
- **`M2-GRP-04`** — Migrated photo storage from MinIO to **Floci** (`floci/floci:latest`, port `4566`) for local dev/CI and optional `AWS_ENDPOINT_URL` / static credentials so real **AWS S3 + IAM roles** work in production with zero code change.
- **`M2-DOC-01`** — Added [ADR 0001: Replace MinIO with Floci](../../docs/adr/0001-replace-minio-with-floci.md) and the M4 storage/SMTP handoff note in [STORAGE-AND-EMAIL.md](./STORAGE-AND-EMAIL.md).

## HTTP routes implemented (`21 / 21`)

- `GET /health` (public)
- `POST /api/groups`, `GET /api/groups`, `GET /api/groups/:id`, `PATCH /api/groups/:id`
- `GET /api/groups/:id/members`, `DELETE /api/groups/:id/members/:userId`
- `POST /api/groups/:id/leave`, `POST /api/groups/:id/transfer-ownership`
- `POST /api/groups/:id/invites`, `GET /api/invites/:token`, `POST /api/invites/:token/accept`, `POST /api/invites/:token/decline`
- `GET /api/notifications`, `POST /api/notifications/:id/read`
- `POST /api/groups/:id/photos/upload-url`, `POST /api/groups/:id/photos`, `GET /api/groups/:id/photos`
- `GET /api/photos/:id/download-url`, `DELETE /api/photos/:id`
- `GET /api/admin/groups`, `POST /api/admin/groups/:id/disband` (`ADMIN` role)

## gRPC methods (`kokom.group.v1.GroupService`)

- `IsMember(group_id, user_id)`
- `ListMembers(group_id)`
- `NotifyMembers(group_id, title, body, exclude_user_ids)`
- Standard gRPC health service (`grpc.health.v1.Health`)

## Commands (run from repo root)

```bash
pnpm --filter @kokom/group dev
pnpm --filter @kokom/group typecheck
pnpm --filter @kokom/group lint
pnpm --filter @kokom/group test
pnpm --filter @kokom/group test:db   # requires PostgreSQL & Valkey
pnpm --filter @kokom/group db:validate
pnpm --filter @kokom/group db:generate
pnpm --filter @kokom/group db:deploy
pnpm --filter @kokom/group db:seed     # dev only; refuses production
```

## M4 deployment notes (email & environment)

- Copy `.env.example` and supply values for `DATABASE_URL` (`?schema=group`), `VALKEY_URL`, `IDENTITY_GRPC_ADDR`, `IDENTITY_JWKS_URL`, `GRPC_TLS_ENABLED=true`, `GRPC_KEY_FILE`, `GRPC_CERT_FILE`, `GRPC_CA_FILE` (production), and `AUTH_ALLOW_TEST_KEY=false`.
- **SMTP / Email & Floci/AWS S3 storage handoff (v0.4 Section 17.1 #10)**: See [STORAGE-AND-EMAIL.md](./STORAGE-AND-EMAIL.md) for the full M4 handoff (env vars, private `kokom-photos` bucket, Block Public Access, CORS JSON, least-privilege IAM policy, Mailpit vs Floci SES/SMTP decision, and pre-launch checklist) and [ADR 0001](../../docs/adr/0001-replace-minio-with-floci.md).
  - **Quick summary:** Use Floci (`floci/floci:latest`, `:4566`, `scripts/init-floci.sh`) for local dev/CI only — **never deploy Floci publicly**. In production omit `AWS_ENDPOINT_URL`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` so real AWS S3 + IAM roles work with zero code change (`MINIO_*` kept temporarily only until root `docker-compose.yml` switches). Mailpit stays optional for dev SMTP; production leaves `SMTP_HOST` unset (in-app only) or uses an external SMTP relay (note: adding auth/TLS to `mailer.ts` is required before using an authenticated relay).
  - **Object layout & security pipeline:** Originals under `groups/{groupId}/photos/{uuid}.{ext}`; 400px WebP thumbnails under `groups/{groupId}/thumbs/{uuid}.webp`. BullMQ worker (`photo-thumbnails`) verifies magic bytes (`file-type`), strips EXIF/GPS (`sharp`), and deletes/soft-deletes disguised non-images.
- **Docker**: Multi-stage Alpine image (`USER node`, OpenSSL installed for Prisma), exposes `4003` (HTTP) and `5003` (gRPC), single start command `node src/main.ts`.
- **Host sizing targets (Section 17.1 #12)**:
  - Group join flow: **< 2 seconds** (verified in `integration-join-flow.test.mjs`)
  - 10 MB photo upload: **< 5 seconds on 4G** (presigned direct-to-S3 PUT + async BullMQ thumbnailing)
  - Scale target: **5,000 users, 500 concurrent calls**
- **Owner (Section 17.1 #13)**: **M2** owns `services/group`, `services/event`, and `packages/grpc`.
- **Rule note**: `group.minSize` is checked against `group.maxSize` on `createGroup` (`minSize > maxSize` rejects invalid rule config) so a creator can create a group before inviting member #2. Confirm with sir if solo groups should be flagged until `minSize` members join.
