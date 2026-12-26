# Call service (M3)

HTTP **4006**, gRPC **5006**, PostgreSQL schema **call**. Implements Kokom v0.3 Call routes and `StartGroupCall`, using real Identity, Group and LiveKit contracts. Event's client now consumes `proto/call/v1/call.proto`.

## Behavior

- Start or reuse one live call per group. The original audio/video mode and event reference remain unchanged on reuse. Room names contain the Call UUID, never a user-controlled name.
- Verify Identity RS256 tokens locally through `@kokom/auth-verify`. Check Group membership, including its disbanded-group restriction, and `feature.calls` before starting or issuing a token.
- Read `call.maxParticipants` and `call.maxDurationMinutes` through `@kokom/rules`, with Valkey caching and `rules.updated` invalidation. Participant limits apply to new admissions; raising a rule does not enlarge an already-created LiveKit room.
- Serialize room starts per group and token admissions per call in PostgreSQL. Pending token reservations count against capacity. Issuing a second token for the same user does not consume another seat. LiveKit also enforces the room's participant limit.
- Issue room-scoped, identity-bound tokens valid for at most 60 seconds, bounded by the call deadline. Audio calls permit microphone publishing; video calls permit microphone and camera. Tokens grant no room-management or data-publishing permissions.
- Save actual attendance from verified LiveKit webhooks. Deduplicate event IDs, distinguish participant session SIDs, retain rejoins, and prevent delayed join events from reopening a closed session. Tokens and API secrets are never stored in the database.
- Poll persisted calls every five seconds for duration expiry and room cleanup. Reconcile attendance with LiveKit to recover missing join/leave callbacks. Cleanup retries after provider outages and process restarts. Duration starts when the call is created; an empty room can close sooner.
- Send ringing notifications through Group. A successful notification is recorded; repeating a start can retry a failed notification. Group's current `NotifyMembers` contract cannot guarantee duplicate-free notification delivery after a lost acknowledgement.

Ending a call persists its end before attempting media cleanup. During a LiveKit outage, existing media may continue until deletion succeeds; newly requested tokens are denied immediately. Self-hosted LiveKit token replay after leaving is bounded by the short token lifetime. Reservations remain until token expiry so a previously issued token cannot silently bypass admission accounting. `room.auto_create: false` prevents old tokens from recreating deleted rooms.

## HTTP and gRPC

All `/api` endpoints require `Authorization: Bearer <Identity access token>` and active group membership. Leave and end still work when `feature.calls` is disabled. The specification permits any current member to end a group call.

| Method | Route                                        | Result                                                                  |
| ------ | -------------------------------------------- | ----------------------------------------------------------------------- |
| POST   | `/api/groups/{id}/calls`                     | `{callId, roomName, status, videoEnabled}`; optional `{video, eventId}` |
| POST   | `/api/calls/{id}/token`                      | `{token, serverUrl, roomName, callId, expiresAt}`                       |
| POST   | `/api/calls/{id}/leave`                      | Disconnect caller, 204                                                  |
| POST   | `/api/calls/{id}/end`                        | End call for everyone, 204                                              |
| GET    | `/api/groups/{id}/calls?limit=20&cursor=...` | `{items, nextCursor}` with participant sessions                         |
| POST   | `/webhooks/livekit`                          | Internal signed raw webhook, 204                                        |
| GET    | `/health`                                    | Process liveness                                                        |
| GET    | `/ready`                                     | Database, cache, JWKS and LiveKit readiness                             |

The gRPC method is `kokom.call.v1.CallService/StartGroupCall`. The initiator must match the forwarded user's verified identity. The Event ID is stored as an external reference without calling back into Event. Requests have bounded gRPC deadlines. See [openapi.json](openapi.json).

Keep `/webhooks/livekit` off the public gateway. It verifies the exact raw payload using LiveKit's SDK before writing any history. A callback cannot bypass Identity authentication on the user API.

## Local setup

Install workspace dependencies with pnpm 9.15.0 and Node 24 or newer. Configure Identity and Group first, or point the address variables to the other laptops. Copy `.env.example` to `.env` without committing credentials. Supply your own local `POSTGRES_PASSWORD`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` (at least 32 characters). Use a URL-safe development database password in Compose's generated database URL.

From the repository root:

```powershell
docker compose --env-file services/call/.env -p kokom-call-dev -f services/call/compose.yml up --build -d
```

Compose starts an independent PostgreSQL database, Valkey, LiveKit, migration job and Call API. It points to real Identity and Group on the host by default; set their address variables for other computers. No fake dependencies or test keys are enabled by default. For containerized services, addresses must use `host.docker.internal` or the appropriate network DNS name, not `127.0.0.1`.

`LIVEKIT_URL` is the private server API URL. `LIVEKIT_PUBLIC_URL` is the WebSocket URL returned to browsers; for LAN testing, use the laptop's reachable IP instead of localhost and set `LIVEKIT_NODE_IP` to that IP so ICE candidates are reachable too. The optional public URL separates browser connectivity from Docker's internal hostname.

For native development, start only `postgres valkey livekit`, set `DATABASE_URL` to the mapped PostgreSQL port 15436, set `VALKEY_URL=redis://127.0.0.1:16379`, then run:

```powershell
pnpm --filter @kokom/call db:generate
pnpm --filter @kokom/call db:deploy
pnpm --filter @kokom/call dev
```

When running natively, change LiveKit's webhook URL to `http://host.docker.internal:4006/webhooks/livekit` in the local configuration. The default Compose webhook URL assumes Call runs in its container.

## Validation

```powershell
pnpm --filter @kokom/call typecheck
pnpm --filter @kokom/call test
pnpm --filter @kokom/call test:db
```

Database tests require a migrated, isolated `DATABASE_URL`; LiveKit tests require `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and optionally `LIVEKIT_URL`. Run these from the full workspace: the combined lifecycle test uses real Identity/Group implementations with in-memory upstream repositories, the existing Event client, real Call PostgreSQL and a real LiveKit server. It does not need real upstream user databases. Never point these tests at production.

Tests cover all HTTP routes, gRPC metadata, initiator impersonation, feature switches, audio grants, signed-webhook tampering, concurrent room creation and reservations, replay/rejoin ordering, maximum duration and real LiveKit room creation/deletion. CI runs these checks in `.github/workflows/call-tests.yml`.

For a manual backend smoke check, set `ACCESS_TOKEN` and `GROUP_ID` to real Identity/Group values and run `pnpm --filter @kokom/call smoke`. The check starts a call, obtains a token, reads history and ends the call; it does not connect microphone or camera devices.

The web app includes group call history, incoming-call notifications, a join screen and LiveKit room controls. Browsers join with microphone and camera off and enable devices through explicit controls. `pnpm --filter @kokom/web test:e2e` verifies two independent browsers exchanging real LiveKit audio/video with synthetic devices, followed by leave/end and history checks. Backend tests remain independent of this browser suite. LiveKit API secrets never enter the frontend.

## Deployment notes

The image runs as UID 1000. Deploy migrations once before starting replicas; runtime roles need access only to the Call schema. `call_admissions` and `webhook_receipts` are internal reliability tables added to the baseline calls/participants schema. Keep webhook receipts while event replays are possible.

Use TLS for service gRPC, HTTPS for JWKS and the LiveKit server API, and WSS for browser signaling. Configure trusted CA, certificate and key paths. The shared gRPC client accepts client certificates for Group's mutual TLS endpoint. Production startup rejects insecure signaling, test keys and incomplete TLS settings. Protect database and cache connections with deployment-managed credentials and TLS.

Compose pins LiveKit v1.14.1. Its local media ports are TCP 7881 and UDP 50000–50020, alongside signaling/API port 7880. LAN/public deployment requires the correct advertised host IP and firewall/NAT configuration; production networks may also need TURN. See LiveKit's [deployment guide](https://docs.livekit.io/transport/self-hosting/deployment/) and [port requirements](https://docs.livekit.io/transport/self-hosting/ports-firewall/). The local configuration is not a public-internet media deployment.

Stop the isolated stack with `docker compose --env-file services/call/.env -p kokom-call-dev -f services/call/compose.yml down`; the database volume is retained. LiveKit stores no recordings in this implementation. Capacity and real device media quality require deployment-specific testing.
