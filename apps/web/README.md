# Kokom Web App (`@kokom/web`)

The shared app now includes Identity, Group, Event, Location, Expense and Call
screens. Real gateway mode is the default; `VITE_API_MODE=fake` enables an
in-memory demo. Group dashboards link to their own expenses, calls, events and
map without hardcoded demo group IDs.

## Start with real services

```powershell
pnpm stack:up
Copy-Item apps/web/.env.example apps/web/.env.local
pnpm --filter @kokom/web dev
```

Set `VITE_GATEWAY_URL` in `.env.local` to the address printed by your stack. The
default is `http://localhost:8080`; a stack configured with `GATEWAY_PORT=28080`
uses `http://127.0.0.1:28080`. Restart Vite after environment changes. Open
`http://localhost:5173` and sign in normally. Development seed credentials are
described in [the startup guide](../../docs/STARTUP.md). No pasted JWT is needed.

Sessions and rotating refresh tokens use tab-scoped session storage. Refreshes
are serialized, logout clears the session, and changing accounts replaces the
query cache and mounted screens. Servers enforce permissions independently of
the UI's protected/admin routes. An expired or rejected refresh returns to login;
temporary upstream failures surface without discarding the saved refresh token.

Expense screens support equal/exact/percentage splits, edits, revision history,
deletion, balances, repayment suggestions and paginated payment history. Money
inputs reject fractional cents. Settlement retries reuse a persisted key and
frozen payment details after ambiguous failures, including reload. Former members
can read eligible financial history through a saved group URL; new writes remain
restricted to current members of active groups with expenses enabled.

Call screens include incoming notifications, history, joining, participant tiles,
microphone/camera controls, leave and end-for-everyone confirmation. Joining keeps
devices off. Microphone/camera capture begins only after the corresponding button
and browser permission. Audio-only grants hide the camera control. Disconnecting
or leaving the screen releases local tracks. LiveKit secrets stay on the server.
Media connection and device controls use the [LiveKit browser SDK](https://docs.livekit.io/reference/client-sdk-js/).

For a demo without backends, set `VITE_API_MODE=fake` and restart Vite. Expense
and Call data then live in memory and reset on reload; real media requires real
mode. The demo user selector is shown only in fake mode.

## Docker web layer

The image serves the SPA as an unprivileged user and proxies API/WebSocket calls
through the existing gateway. Production bundles use the same origin and load
the LiveKit client only when the call room is opened.

```powershell
docker compose --env-file .local/stack.env -p kokom-shared -f docker-compose.yml -f docker-compose.web.yml up --build -d --wait web
```

Open `http://127.0.0.1:5173`. `WEB_PORT` and `WEB_BIND_ADDR` override its host
binding; add any different browser origin to the gateway's exact CORS allowlist.
Before `pnpm stack:down`, stop this optional layer with the same Compose files
and `stop web`. This local HTTP container still needs M4's HTTPS ingress for a
real deployment and browser device access outside localhost.

## Verification

```powershell
pnpm --filter @kokom/web lint
pnpm --filter @kokom/web test
pnpm --filter @kokom/web build
pnpm smoke
pnpm --filter @kokom/web exec playwright install chromium
pnpm --filter @kokom/web test:e2e
```

Browser tests need the real shared stack. They start an isolated Vite process on
5173 using the gateway port from `.local/stack.env`. Keep 5173 free or set
`WEB_BASE_URL=http://127.0.0.1:5173` to test the running Docker image. Override
`SMOKE_GATEWAY_URL` for another configured development gateway. Tests use synthetic
devices and separate sessions; physical devices/LAN quality still need the
[manual demo checklist](../../docs/DEMO.md). Test traces are disabled to avoid
recording authorization responses. Failure artifacts remain local and ignored.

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

### Existing Group/Event integration

The shell mounts `groupRoutes` and `eventRoutes` with their providers and scoped
styles. Real mode uses the gateway HTTP adapters; fake mode uses their existing
demo implementations. The Event call action opens the shared Call room.

## M2-EVT-01 (Event Service Pages with Dummy Data)

All event-service pages live in the isolated `src/features/events/` folder:

| Route                    | Page              | Purpose                                                                                                                    |
| ------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/groups/:id/events`     | `EventListPage`   | List events, filter (All/Upcoming/Canceled), RSVP counts, `feature.events` toggle                                          |
| `/groups/:id/events/new` | `CreateEventPage` | Create event (title, date/time, place, description)                                                                        |
| `/events/:id`            | `EventDetailPage` | Details, creator-only edit & cancel, interactive RSVP cards (YES/NO/MAYBE), Call the Group button (`feature.calls` toggle) |
