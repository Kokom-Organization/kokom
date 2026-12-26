# group-service (M2)

Ports: HTTP **4003**, gRPC **5003**. PostgreSQL schema: `"group"`.

## Status

- **`M2-SH-01`** — Schema, migration, OpenAPI draft, and shared `proto/group/v1/group.proto` merged.
- **`M2-GRP-02`** — Core service complete: groups, memberships, invites, atomic join transaction (`SELECT ... FOR UPDATE` with age & size rules), leave/remove/transfer ownership, admin list/disband, in-app notifications, email via Nodemailer, gRPC `GroupService` (`IsMember`, `ListMembers`, `NotifyMembers` + gRPC health), Valkey cache & `rules.updated` pub/sub invalidation, real `@kokom/auth-verify` & `@kokom/rules`, Dockerfile, dev seed, unit/API/gRPC/concurrency tests, and GitHub Actions CI.
- **`M2-GRP-03`** — Photo albums complete: all 5 HTTP routes (`upload-url`, confirm, list, `download-url`, delete), S3-compatible presigned URLs, `feature.images`, `media.maxImageBytes` (10 MB) and atomic `media.maxGroupStorageBytes` (1 GB) quota checks, `file-type` magic-byte verification, `sharp` EXIF/GPS stripping + 400px WebP thumbnails, and BullMQ `photo-thumbnails` worker.
- **`M2-GRP-04`** — Migrated photo storage from MinIO to **Floci** (`floci/floci:latest`, port `4566`) for local dev/CI and optional `AWS_ENDPOINT_URL` / static credentials so real **AWS S3 + IAM roles** work in production with zero code change.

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
- **SMTP / Email**: In development point `SMTP_HOST` / `SMTP_PORT` at Mailpit (`1025`, UI `8025`) with `SMTP_FROM=no-reply@kokom.local`. If `SMTP_HOST` is omitted, in-app notifications still save and email sending is cleanly skipped. For production email, provide an external SMTP relay host/port and verified `SMTP_FROM`.
- **Floci (local) / AWS S3 (production) photo storage (v0.4 Section 17.1 #10)**:
  - Canonical env vars:
    - `AWS_ENDPOINT_URL`: local Floci only (e.g. `http://s3.localhost.floci.io:4566`, or `http://<LAN-IP>:4566` for LAN browser uploads). **Never** use a Docker-internal hostname like `http://floci:4566`, because presigned URLs are sent directly to browsers. **Omit in production** so real AWS S3 is used (`forcePathStyle: false`).
    - `AWS_REGION`: AWS region of the bucket (default `us-east-1`).
    - `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`: `test` / `test` for local Floci only. **Omit both in production** so the AWS SDK uses the host IAM role automatically.
    - `S3_BUCKET`: bucket name (`kokom-photos`).
    - \_(Temporary compatibility fallback: `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, `MINIO_BUCKET` are still accepted until root `docker-compose.yml` switches to the `AWS\__`/`S3_BUCKET` names.)\*
  - **Local setup**: `docker compose -f docker-compose.laptop2.yml up -d` (or the shared `docker-compose.infra.yml`) starts `floci/floci:latest` on port `4566` and runs `scripts/init-floci.sh` to create the private `kokom-photos` bucket and CORS rule. **Floci is strictly for local dev, testing, and CI — never deploy Floci publicly.** Production enforces rejecting any `floci` endpoint when `NODE_ENV=production`.
  - **Access policy**: Keep bucket **private** (Block Public Access enabled: `BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets`). All browser uploads and downloads go exclusively through short-lived presigned URLs issued by `group-service` (`PUT` 5 min, `GET` 15 min) after JWT and membership checks.
  - **CORS**: Allow `PUT`, `GET`, and `HEAD` from exact frontend origins (`GATEWAY_CORS_ORIGINS` / `http://localhost:5173`, production domain in prod) with `AllowedHeaders: ["*"]` and `ExposeHeaders: ["ETag", "x-amz-request-id"]` (matches `scripts/init-floci.sh`).
  - **Object layout**: raw/cleaned originals under `groups/{groupId}/photos/{uuid}.{ext}`; 400px WebP thumbnails under `groups/{groupId}/thumbs/{uuid}.webp`.
  - **Security pipeline**: BullMQ worker (`photo-thumbnails` queue on Valkey) verifies true file magic bytes with `file-type`, auto-orients and strips all EXIF/GPS metadata with `sharp`, overwrites the original with the cleaned buffer, and stores the thumbnail. Disguised/non-image uploads are deleted from S3 storage and soft-deleted in PostgreSQL.
- **Docker**: Multi-stage Alpine image (`USER node`, OpenSSL installed for Prisma), exposes `4003` (HTTP) and `5003` (gRPC), single start command `node src/main.ts`.
- **Host sizing targets (Section 17.1 #12)**:
  - Group join flow: **< 2 seconds** (verified in `integration-join-flow.test.mjs`)
  - 10 MB photo upload: **< 5 seconds on 4G** (presigned direct-to-S3 PUT + async BullMQ thumbnailing)
  - Scale target: **5,000 users, 500 concurrent calls**
- **Owner (Section 17.1 #13)**: **M2** owns `services/group`, `services/event`, and `packages/grpc`.
- **Rule note**: `group.minSize` is checked against `group.maxSize` on `createGroup` (`minSize > maxSize` rejects invalid rule config) so a creator can create a group before inviting member #2. Confirm with sir if solo groups should be flagged until `minSize` members join.
