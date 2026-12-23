# Kokom Web App (`@kokom/web`)

## M2-GRP-01 (Group Service Pages with Dummy Data)

All group-service pages live in the isolated `src/features/groups/` folder so they plug straight into M3's web app shell (`M3-SH-01`) without conflicts.

### Pages & Routes

| Route                          | Page                 | Purpose                                                                               |
| ------------------------------ | -------------------- | ------------------------------------------------------------------------------------- |
| `/groups`                      | `GroupListPage`      | List caller's groups, search, quick links                                             |
| `/groups/new`                  | `CreateGroupPage`    | Create a new group (shows size rules)                                                 |
| `/groups/:id`                  | `GroupDashboardPage` | Overview, rename, invite modal trigger, leave group                                   |
| `/groups/:id/members`          | `MembersPage`        | Member list, remove member, transfer ownership, leave                                 |
| `/invites` / `/invites/:token` | `AcceptInvitePage`   | Preview invite, accept (age/size checks), decline                                     |
| `/notifications`               | `NotificationsPage`  | In-app notifications, unread filter, mark read                                        |
| `/groups/:id/photos`           | `PhotoGalleryPage`   | Gallery, storage bar, presigned upload, download URL, delete, `feature.images` toggle |
| `/admin/groups`                | `AdminGroupsPage`    | Admin group list, filter, disband                                                     |

### Commands (from repo root)

```bash
pnpm --filter @kokom/web dev
pnpm --filter @kokom/web typecheck
pnpm --filter @kokom/web test
pnpm --filter @kokom/web build
pnpm --filter @kokom/web lint
```

### Integrating with M3's shell (`M3-SH-01`) & real APIs (`M2-INT-01`)

1. Import `groupRoutes`, `GroupApiProvider`, and `features/groups/groups.css` from `src/features/groups/index.ts`.
2. Import `eventRoutes`, `EventApiProvider`, and `features/events/events.css` from `src/features/events/index.ts`.
3. Mount `groupRoutes` and `eventRoutes` inside the shared React Router config.
4. Replace `createFakeGroupApi()` / `createFakeEventApi()` with OpenAPI HTTP clients targeting the gateway (`http://localhost:8080`) in `M2-INT-01` — no page components need changes.

## M2-EVT-01 (Event Service Pages with Dummy Data)

All event-service pages live in the isolated `src/features/events/` folder:

| Route                    | Page              | Purpose                                                                                                                    |
| ------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/groups/:id/events`     | `EventListPage`   | List events, filter (All/Upcoming/Canceled), RSVP counts, `feature.events` toggle                                          |
| `/groups/:id/events/new` | `CreateEventPage` | Create event (title, date/time, place, description)                                                                        |
| `/events/:id`            | `EventDetailPage` | Details, creator-only edit & cancel, interactive RSVP cards (YES/NO/MAYBE), Call the Group button (`feature.calls` toggle) |
