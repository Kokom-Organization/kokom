# Group Storage & Email Handoff (M4 Handoff — Spec v0.4 Section 17.1 #10)

This document defines the production AWS S3 photo storage setup, local Floci emulation rules, and SMTP/email decision for `group-service` (HTTP `:4003`, gRPC `:5003`).

See also: [ADR 0001: Replace MinIO with Floci](../../docs/adr/0001-replace-minio-with-floci.md).

## 1. Photo Storage Environment Variables

| Variable                | Local / CI (Floci)                                                               | Production (AWS S3)                        |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------ |
| `AWS_ENDPOINT_URL`      | `http://s3.localhost.floci.io:4566` (or `http://<LAN-IP>:4566` for LAN browsers) | **Omit / leave unset** (uses real AWS S3)  |
| `AWS_REGION`            | `us-east-1`                                                                      | Target AWS region (e.g. `ap-south-1`)      |
| `AWS_ACCESS_KEY_ID`     | `test`                                                                           | **Omit / leave unset** (uses IAM role)     |
| `AWS_SECRET_ACCESS_KEY` | `test`                                                                           | **Omit / leave unset** (uses IAM role)     |
| `S3_BUCKET`             | `kokom-photos`                                                                   | `kokom-photos` (or env-scoped bucket name) |

Notes:

- **Never deploy Floci publicly.** `services/group/src/config.ts` rejects any endpoint containing `floci` when `NODE_ENV=production`.
- **Browser-reachable URLs:** Presigned URLs are returned verbatim to browsers without rewriting. Locally, never set `AWS_ENDPOINT_URL=http://floci:4566` (Docker-internal name browsers cannot reach).
- **Path-style vs virtual-hosted-style:** `services/group/src/clients/storage.ts` automatically sets `forcePathStyle: true` only when `AWS_ENDPOINT_URL` is set, and `forcePathStyle: false` when omitted for real AWS S3.
- **Temporary fallback:** `MINIO_ENDPOINT`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, and `MINIO_BUCKET` remain accepted as deprecated aliases only until root `docker-compose.yml` switches to the `AWS_*` / `S3_BUCKET` names.

## 2. Private Bucket Configuration (`kokom-photos`)

Keep the bucket **private** in all environments — anonymous reads/writes must return `403`.

- Enable **S3 Block Public Access** (all four flags `true`):
  - `BlockPublicAcls: true`
  - `IgnorePublicAcls: true`
  - `BlockPublicPolicy: true`
  - `RestrictPublicBuckets: true`
- Keep **Object Ownership** as `BucketOwnerEnforced` (ACLs disabled).
- All browser uploads and downloads go exclusively through short-lived presigned URLs issued by `group-service` after JWT verification and group membership checks:
  - `PUT` upload URL TTL: **5 minutes** (`300s`), capped by `media.maxImageBytes` (default 10 MB) and atomic `media.maxGroupStorageBytes` (default 1 GB) rules.
  - `GET` download URL TTL: **15 minutes** (`900s`).
- Object key layout:
  - Cleaned originals (EXIF/GPS stripped via `sharp`): `groups/{groupId}/photos/{uuid}.{ext}`
  - 400px WebP thumbnails (via BullMQ `photo-thumbnails` worker): `groups/{groupId}/thumbs/{uuid}.webp`
- Disguised or non-image uploads failing `file-type` magic-byte inspection are deleted from S3 and soft-deleted in PostgreSQL.

## 3. Browser CORS Rule

Apply exact frontend origins only (no wildcard `*`). Production should replace `http://localhost:5173` with the HTTPS domain serving `apps/web`.

This matches `scripts/init-floci.sh` used in local dev and CI:

```json
{
  "CORSRules": [
    {
      "AllowedOrigins": ["https://app.example.com"],
      "AllowedMethods": ["GET", "PUT", "HEAD"],
      "AllowedHeaders": ["*"],
      "ExposeHeaders": ["ETag", "x-amz-request-id"],
      "MaxAgeSeconds": 300
    }
  ]
}
```

## 4. Production AWS IAM Policy (Least Privilege)

Attach this policy to the IAM role used by the `group-service` host/task (no static access keys in `.env` or Git):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "GroupPhotoObjectAccess",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::kokom-photos/groups/*"
    }
  ]
}
```

_(Note: `HeadObject` is authorized by `s3:GetObject` in AWS IAM. Add `s3:ListBucket` only if M4 requires operational listing checks from the same role.)_

## 5. Email / SMTP Decision: Mailpit vs Floci SES/SMTP

**Current implementation:** `services/group/src/clients/mailer.ts` sends invite and notification emails using **Nodemailer over plain SMTP** configured by `SMTP_HOST`, `SMTP_PORT` (default `1025`), and `SMTP_FROM` (default `no-reply@kokom.local`). If `SMTP_HOST` is omitted, in-app notifications still save normally and email sending is cleanly skipped.

| Option                           | Scope           | Pros                                                                                                         | Cons                                                                                        |
| -------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| **Mailpit** (`1025` / UI `8025`) | Dev only (opt.) | Zero code change; instant web UI inbox for inspecting invite links; already in `docker-compose.laptop2.yml`. | Extra optional container when testing emails locally; not for production.                   |
| **Floci SES / SMTP**             | Dev only        | Reuses the existing Floci container without Mailpit.                                                         | Requires switching `mailer.ts` from Nodemailer SMTP to AWS SDK SES (extra code + prod IAM). |
| **External SMTP relay**          | Production      | Works with AWS SES SMTP interface, Postmark, Brevo, Resend, etc. via standard `SMTP_*` env vars.             | Requires verified sender domain/address and (usually) SMTP auth + TLS.                      |

### Decision for v1

- **Development:** Keep **Mailpit** as an **optional** development-only SMTP inbox (omit `SMTP_HOST` when email inspection is not needed). Do **not** migrate `mailer.ts` to Floci SES for v1 — it adds unnecessary AWS SDK SES coupling with no benefit over standard SMTP.
- **Production:** Leave Mailpit out completely. Either:
  - Leave `SMTP_HOST` unset if only in-app notifications are needed for initial launch, **or**
  - Point `SMTP_HOST` / `SMTP_PORT` / `SMTP_FROM` at an external SMTP relay with a verified sender domain.

> **Note for M4:** `services/group/src/clients/mailer.ts` currently creates an unauthenticated, non-TLS Nodemailer transport (`secure: false`, no `SMTP_USER` / `SMTP_PASS`). Before connecting an authenticated TLS SMTP relay (such as AWS SES SMTP credentials), open an issue for M2 to add optional `SMTP_USER`, `SMTP_PASS`, and `SMTP_SECURE` env vars.

## 6. M4 Pre-Launch Checklist

- [ ] Provision real AWS S3 bucket `kokom-photos` (no Floci in production).
- [ ] Verify all four S3 Block Public Access flags are enabled (`anonymous GET` returns `403`).
- [ ] Apply the exact-origin CORS rule for the production HTTPS web origin.
- [ ] Attach the least-privilege IAM role above to the `group-service` runtime.
- [ ] Confirm `AWS_ENDPOINT_URL`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` are **unset** in production env.
- [ ] Set `AWS_REGION` and `S3_BUCKET=kokom-photos` (plus `NODE_ENV=production`, `GRPC_TLS_ENABLED=true`, `AUTH_ALLOW_TEST_KEY=false`).
- [ ] Decide whether launch runs in-app-only (`SMTP_HOST` unset) or uses an external SMTP relay (if auth/TLS is required, notify M2 first).
