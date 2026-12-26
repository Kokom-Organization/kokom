# Group chat

Each group opens at `/groups/:id` with text chat and recorded voice notes. Existing group tools remain in the sidebar (desktop) or quick links (mobile). Group settings, invitations, rename and leave actions are at `/groups/:id/overview`.

The UI follows Kokom's pastel design reference. MurMur was reviewed for messaging behavior; this implementation uses Kokom's existing authentication and Group service.

## Run with the three laptops

No extra service or Socket.IO server is required. **M2 owns the chat backend**, because chat belongs to Group. After updating the code on M2:

```powershell
pnpm --filter @kokom/group db:deploy
pnpm --filter @kokom/group dev
```

Run the migration using M2's existing Group `DATABASE_URL`. Restart the Group process if it was already running. On M3, rebuild/restart the gateway and frontend using your existing LAN Compose setup, or restart Vite for development. The gateway must include the new `/api/messages` route and `X-Voice-Duration-Ms` CORS header. Do not replace any laptop IP with a literal `<M3-IP>` placeholder or put backslashes into URL values.

Open a group as two members in separate browsers. Send text in both directions, record/stop/preview/send a voice note, play it as the other member, and reload to confirm persistence. A member who leaves or is removed loses access to history, live updates and voice downloads.

**Browser microphone recording requires HTTPS or localhost.** `http://10.162.244.174:5173` supports text, but browsers normally block microphone capture there. Use a trusted HTTPS development endpoint for remote laptops; `http://localhost` works for the laptop hosting the browser preview. The UI explains this when recording is unavailable. Existing calls also require a secure browser context for microphone/camera capture.

## Behavior and storage

- Text: 1–4,000 characters; rendered as text, never HTML.
- Voice: WebM, Ogg or MP4 container, maximum 1,000,000 bytes and declared duration up to 120 seconds. Recording stops around two minutes; oversized recordings are rejected. Container bytes are checked against the declared MIME type. Duration metadata is supplied by the recording client, rather than a server media decoder.
- Recordings use the microphone only after clicking Record. Stop produces a private local preview; Cancel/Discard releases the microphone or discards the preview. Navigation releases capture and playback URLs.
- Text and voice metadata plus bounded voice blobs persist in Group PostgreSQL. Audio is served only through authenticated endpoints after a current-membership check. This avoids an additional storage dependency during LAN testing; production needs an agreed retention/quota policy and, for larger usage, private object storage. Database backups include voice data.
- Client UUIDs provide idempotency per group and sender. Retrying the same message returns the original; changing its payload returns 409. Database transactions serialize concurrent retries and recheck membership/disbanding before insertion.
- Live updates use authenticated fetch/SSE, with membership/token rechecks, 45-second connections and reconnect/backfill. Up to four streams per user are allowed. The existing API rate limits remain active.
- History uses a stable newest-first cursor. Disbanded groups are read-only for members. There are no delivery/read receipts, transcription or message notifications in this change.

## HTTP endpoints

All endpoints require `Authorization: Bearer <access-token>`.

| Method | Path                                                    | Body / response                                                                                         |
| ------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| GET    | `/api/groups/:id/messages?before=<message-id>&limit=30` | `{ items: Message[], nextCursor: string \| null }`, newest first; limit 1–100                           |
| POST   | `/api/groups/:id/messages`                              | JSON `{ clientMessageId: UUID, text: string }`; 201 new / 200 retry                                     |
| POST   | `/api/groups/:id/messages/voice`                        | Raw audio; `Content-Type`, `Idempotency-Key: UUID`, `X-Voice-Duration-Ms: integer`; 201 new / 200 retry |
| GET    | `/api/groups/:id/messages/stream`                       | `text/event-stream`; JSON `connected` / `refresh` events and comment heartbeats                         |
| GET    | `/api/messages/:id/voice`                               | Private audio bytes with original MIME type; `Cache-Control: private, no-store`                         |

`Message` contains `id`, `groupId`, `senderId`, `senderName`, `clientMessageId`, `type` (`TEXT` or `VOICE`), `text`, `createdAt` and nullable `voice: { mimeType, durationMs, sizeBytes }`. Sender identity comes from authentication and Identity service, never the request body. Audio bytes and idempotency fingerprints are excluded from history responses.

## Verification

```powershell
pnpm --filter @kokom/group test
# With Group's migrated DATABASE_URL:
pnpm --filter @kokom/group test:db
pnpm --filter @kokom/web build
pnpm --filter @kokom/web test
# Set WEB_BASE_URL and SMOKE_GATEWAY_URL to your running preview/test stack:
pnpm --filter @kokom/web exec playwright test e2e/chat.spec.mjs
```

The browser test creates two test accounts and a group, exchanges text through live updates, retries a failed send, records synthetic microphone input, verifies authenticated voice playback, checks reload/mobile layout and group links, then verifies loss of access after leaving. Synthetic microphone input is used only by the test; the application uses the user's microphone.

Validated locally: web production build, Group type check and 22 unit tests, 25 web unit tests, 10 gateway tests, the PostgreSQL chat integration test and the two-browser acceptance test. Formatting passes for the changed chat files; the repository-wide web formatting check reports 65 pre-existing files outside this change.
