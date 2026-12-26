# ADR 0001: Replace MinIO with Floci for local AWS/S3 emulation

- **Status:** Proposed — pending review by M1, M2, and M3 (`M2-DOC-01`)
- **Date:** 2026-12-26
- **Owner:** M2 (`group-service` photo albums)
- **Reviewers:** M1, M2, M3
- **Spec Reference:** `docs/KOKOM-SPEC.pdf` v0.4 — Sections 2.1, 5, 12, 13 (`M2-GRP-04`, `M2-DOC-01`), 17, and Decision #9

## Context

In Kokom v0.3, Laptop 2 (`docker-compose.laptop2.yml`) used MinIO (`minio/minio`, `minio/mc` on ports `9000`/`9001`) for local S3-compatible photo storage in `group-service`.

Two issues made MinIO a poor long-term local emulator:

1. **Image availability and maintenance risk:** Official `minio/minio` and `minio/mc` images were removed from Docker Hub, breaking clean pulls for new laptops and CI runs. Falling back to third-party mirrors (e.g., `pgsty/minio`) adds supply-chain and maintenance risk.
2. **AWS S3 parity and shared startup layer:** Production targets real AWS S3 with IAM roles (Section 17.3). v0.4 introduces a unified startup layer (`docker-compose.infra.yml`) with PostgreSQL, Valkey, LiveKit, and one local AWS emulator on port `4566`. Using MinIO required MinIO-specific env vars (`MINIO_*`) and unconditional `forcePathStyle: true`, diverging from standard AWS SDK v3 behavior.

## Decision

Replace MinIO with **Floci** (`floci/floci:latest`, port `4566`) for **local development, testing, and CI only**, and migrate `group-service` to standard AWS S3 environment variables:

- `AWS_ENDPOINT_URL` — optional; set only locally/CI (e.g., `http://s3.localhost.floci.io:4566` or `http://<LAN-IP>:4566`). **Omitted in production.**
- `AWS_REGION` — AWS region of the bucket (default `us-east-1`).
- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` — optional; `test` / `test` for local Floci only. **Omitted in production** so the AWS SDK uses the host IAM role automatically.
- `S3_BUCKET` — bucket name (`kokom-photos`).

Implementation details (delivered in `M2-GRP-04`):

- `services/group/src/clients/storage.ts` enables `forcePathStyle: true` **only** when `AWS_ENDPOINT_URL` is provided; real AWS S3 uses virtual-hosted-style URLs (`forcePathStyle: false`) and the default IAM credential provider chain with zero code changes.
- `services/group/src/config.ts` validates that static keys are either both provided or both omitted, and blocks any `floci` endpoint hostname when `NODE_ENV=production`.
- `scripts/init-floci.sh` runs once after Floci is healthy (in both `docker-compose.infra.yml` and `docker-compose.laptop2.yml`) to create the private `kokom-photos` bucket with S3 Block Public Access enabled and browser CORS configured for exact origins (`GATEWAY_CORS_ORIGINS` / `S3_CORS_ORIGINS`).
- Legacy `MINIO_*` env vars remain accepted strictly as a temporary fallback in `config.ts` until root `docker-compose.yml` is updated to pass `AWS_*` / `S3_BUCKET`.

## Alternatives Considered

| Option                              | Why not chosen                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| Official `minio/minio` + `minio/mc` | Removed from Docker Hub; fresh laptop/CI setup fails without private mirrors.               |
| Mirror (`pgsty/minio`, `pgsty/mc`)  | Unofficial mirror; still uses non-AWS env names and does not align with v0.4 startup stack. |
| Real AWS S3 dev bucket per laptop   | Requires cloud accounts, IAM keys, and internet access for local dev and GitHub Actions CI. |
| LocalStack                          | Heavier footprint and licensing/auth requirements compared to Floci for local S3 emulation. |

## Security and Production Guardrails

- **Floci is strictly for local development, testing, and CI. Never deploy Floci publicly.**
- Production uses **real AWS S3 + IAM role** (`AWS_ENDPOINT_URL`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` unset).
- Bucket `kokom-photos` stays **private** (all four Block Public Access settings enabled; anonymous `GET` returns `403`).
- Presigned URLs sent to browsers must use a **browser-reachable address** (`http://s3.localhost.floci.io:4566` on one laptop, or `http://<LAN-IP>:4566` across LAN), never a Docker-internal name like `http://floci:4566`.
- Exact-origin CORS rules allow only `GET`, `PUT`, and `HEAD` from configured frontend origins (no wildcard `*`).

## Consequences

**Positive:**

- Reliable, reproducible local and CI pulls (`floci/floci:latest` + `amazon/aws-cli:2.24.0`).
- Zero code change between local Floci and production AWS S3 + IAM roles.
- Shared `scripts/init-floci.sh` keeps `docker-compose.infra.yml` and `docker-compose.laptop2.yml` consistent.
- Optional path later for local AWS service emulation (e.g., SES) without adding more containers.

**Negative / Trade-offs:**

- Host clients using `http://s3.localhost.floci.io:4566` rely on DNS resolving `localhost.floci.io` to loopback (on isolated offline LANs, use `http://<LAN-IP>:4566`).
- Temporary `MINIO_*` fallback remains in `services/group/src/config.ts` until M3 updates root `docker-compose.yml`.

## Review Sign-Off

- [ ] **M1** — Reviewed & approved
- [ ] **M2** — Reviewed & approved
- [ ] **M3** — Reviewed & approved
