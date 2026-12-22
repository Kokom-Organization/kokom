# Event database

`schema.prisma` defines the three tables owned by `event-service` in PostgreSQL schema `"event"` (`DATABASE_URL` ends with `?schema=event`).

Tables:
- `events` — group events (`group_id` and `created_by` are text IDs from Group/Identity, no cross-service foreign keys)
- `rsvps` — one row per `(event_id, user_id)` with `status` constrained to `YES`, `NO`, or `MAYBE`
- `reminders` — scheduled reminders with a partial index on `remind_at WHERE sent_at IS NULL`

Commands (run from the repo root):

```bash
npm run db:validate --workspace=@kokom/event
npm run db:generate --workspace=@kokom/event
npm run db:deploy --workspace=@kokom/event
```
