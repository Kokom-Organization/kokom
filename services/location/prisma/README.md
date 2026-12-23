# Location Prisma schema

Baseline: `docs/database/template.sql`, Location block.
`DATABASE_URL` must select `?schema=location`.

Constraints enforced in `migrations/202612220001_initial/migration.sql`:

- `location_shares`: `UNIQUE (group_id, user_id)`, `CHECK (expires_at > started_at)`, coordinate bounds `[-90, 90]` / `[-180, 180]`, and `CHECK (num_nonnulls(last_lat, last_lng, last_at) IN (0, 3))`.
- `pins`: coordinate bounds `[-90, 90]` / `[-180, 180]` and index on `(group_id, expires_at)`.

Retention policy (`docs/database/product-decisions.md`): clear stored coordinates on stop and
within 5 minutes after expiry; delete expired pins within the same cleanup window.
