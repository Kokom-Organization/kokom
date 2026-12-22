# Group database

`schema.prisma` defines the five tables owned by `group-service` in PostgreSQL schema `"group"` (`DATABASE_URL` ends with `?schema=group`).

Tables:
- `groups` — group name, `owner_id` (text, from Identity), optional `disbanded_at`
- `memberships` — group members and roles (`MEMBER` or `OWNER`), partial unique index enforces at most one `OWNER` per group
- `invites` — invite tokens with expiry, `max_uses`, `use_count`, and optional `revoked_at`
- `notifications` — in-app notifications per user (optionally tied to a group)
- `photos` — photo object metadata (`object_key`, `thumbnail_key`, `mime_type`, `size_bytes` as `BigInt`, soft delete `deleted_at`)

Commands (run from the repo root):

```bash
npm run db:validate --workspace=@kokom/group
npm run db:generate --workspace=@kokom/group
npm run db:deploy --workspace=@kokom/group
```

> Product decisions follow-up: `docs/database/product-decisions.md` recommends adding `left_at` on `memberships` later for former-member financial access. Keep this baseline migration matching `template.sql` until M1, M2, and M3 approve the contract update.
