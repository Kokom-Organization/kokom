# Kokom messenger build

This adapts the design and main product flows from [Microservice-build](https://github.com/sarathimahathi/Microservice-build) to Kokom's existing TypeScript/Node services. Existing accounts, databases, REST contracts, and the three-laptop division remain in place.

## Ownership

| Laptop | Services                                                 | Changes in this build                                                                                                                                                 |
| ------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1     | Identity 4001 / gRPC 5001; Location 4002                 | Existing authentication, profiles, rules and location APIs remain authoritative. Android uses those same location endpoints.                                          |
| M2     | Group 4003 / gRPC 5003; Event 4004                       | Encrypted group/private messaging, contacts, receipts, deletion, recovery metadata, background authorization, browser push and optional FCM are modules inside Group. |
| M3     | Expense 4005; Call 4006; gateway 8080; web 5173; LiveKit | Messenger workspace and existing feature pages. Gateway forwards `/api/secure` to M2. Existing Call supports private conversations through M2's membership RPC.       |

No Java/Spring backend or Keycloak deployment is introduced. Android has its own native Kotlin shell around the same web application.

## Product flows

- Responsive dark violet workspace, light mode, persistent conversations, search, favourites, local archive preferences, and unread indicators.
- Existing group chat, drafts, emoji selection, voice notes, shared expenses/events/photos/location, and group management.
- Choose **Encrypted chat** inside a group for the new encrypted conversation. **Earlier chat** returns to existing history; old messages are not relabelled as encrypted or rewritten.
- Choose the person icon next to **Chats** for private conversations with members of your groups.
- Encrypted text, images, voice notes, audio/video files and PDFs; file contents and names are inside signed encrypted envelopes. Maximum file size: 8 MB.
- Single check: accepted by the server. Double check: delivered to every recipient. Highlighted double check: read by every recipient. Downloading history records delivery; reading requires an open, visible conversation and successful decryption.
- Reply, search loaded decrypted history, delete for yourself, or delete your own message for everyone.
- Encrypted IndexedDB outbox survives reloads. Network recovery retries with the same request identifier. Changed membership or keys blocks the original queued write and requires review.
- Recovery-secret device linking and optional WebAuthn PRF restore passkeys. Passkey support depends on the browser/provider and original origin; keep the recovery secret.
- Group and private audio/video call entry points use M3's existing Call/LiveKit implementation. These media calls retain the existing LiveKit transport security; the new OpenPGP message encryption does not change media-call encryption.
- Browser/PWA Web Push and optional native Android FCM use generic notification text without message contents.
- Existing events/RSVPs, expenses/settlements, media galleries, location/pins, profiles, rules, reports and admin pages remain connected to their current services.

## Upgrade the three laptops

### New API surface

All routes below are served by M2 Group through the existing gateway. Except for the separately scoped background endpoint, they require the current M1 bearer token and an active account.

| Resource                                               | Operations                                                                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/groups/chat/previews`                            | POST a bounded batch of group IDs; returns public latest-message metadata, with an opaque encrypted-message label for encrypted history. |
| `/api/secure/identity`                                 | GET the caller's identity; POST first enrollment. Existing identities cannot be silently replaced.                                       |
| `/api/secure/contacts`, `/api/secure/directs`          | GET public contact/conversation lists; POST `/directs` with a shared-group peer to create or reuse a private conversation.               |
| `/api/secure/rooms/:id/audience`                       | GET current participants and public keys after membership checks.                                                                        |
| `/api/secure/rooms/:id/messages`                       | GET paginated history; POST a signed encrypted envelope and optional encrypted binary attachment encoded as base64.                      |
| `/api/secure/rooms/:id/read`                           | POST bounded message IDs to acknowledge successful reading.                                                                              |
| `/api/secure/rooms/:id/messages/:messageId`            | DELETE with scope `me` or `everyone`; the latter requires the sender.                                                                    |
| `/api/secure/rooms/:id/messages/:messageId/attachment` | GET ciphertext after a fresh membership check.                                                                                           |
| `/api/secure/rooms/:id/identities`                     | POST historical sender IDs to obtain public signature-verification keys.                                                                 |
| `/api/secure/tickets`                                  | POST a bounded background capability; DELETE to revoke the account's capabilities.                                                       |
| `/api/secure/background`                               | POST encrypted writes only, authenticated by `X-Kokom-Outbox`; this capability cannot read history, identities or other APIs.            |
| `/api/secure/passkeys`                                 | GET/POST account-scoped encrypted recovery envelopes; DELETE `/passkeys/:credential` removes one.                                        |
| `/api/secure/push`                                     | GET the public VAPID key; POST/DELETE a browser subscription. POST/DELETE `/push/native` manages the current Android device token.       |

Keep each laptop's existing environment files, database URLs, volumes and keys. Update the checkout and install the lockfile on each laptop:

```powershell
pnpm.cmd install --frozen-lockfile
```

On **M2**, use its existing Group `DATABASE_URL` and apply the additive migrations:

```powershell
pnpm.cmd --filter @kokom/group db:deploy
pnpm.cmd --filter @kokom/group db:generate
```

Restart Group and Event using your existing launcher. The new tables belong to M2's Group schema. Do not reset or recreate any database. M1 requires no database migration for this build.

On **M3**, rebuild/restart the gateway and web app through your existing [LAN setup](THREE-LAPTOP.md). For the documented LAN Compose deployment:

```powershell
docker compose --env-file gateway/.env -p kokom-m3-lan -f docker-compose.m3-lan.yml up --build -d --wait --wait-timeout 180
```

For an existing native development setup, restart the gateway and run:

```powershell
pnpm.cmd --filter @kokom/web dev
```

Use **HTTPS or localhost** for encryption, service workers, microphone/camera access and passkeys. Plain HTTP laptop-IP URLs are insufficient for these browser features. Keep the established origin when linking devices or restoring passkeys. Existing LAN service addresses remain configured through the existing environment files.

`VITE_API_MODE=fake` still previews the existing six-service features. Encryption and private-chat routes require a running M2 backend; they do not silently substitute fake encrypted storage.

## Keys and recovery

The first encrypted-chat visit creates an OpenPGP account identity. Only a public key and passphrase-protected private key are uploaded. The recovery secret is wrapped locally with a non-exportable AES-GCM device key in IndexedDB. Message plaintext is decrypted in the client. Contact fingerprints are pinned locally; unexpected changes block opening/sending.

Save the recovery secret before removing a device or clearing its browser storage. On a new device, sign in with the same account, open encrypted chat and enter the secret. A supported PRF passkey can also restore it. Restoring M2's protected-key records alone cannot recreate a lost recovery secret.

Current group membership is checked for reads, downloads and writes. Private conversations are available only to their two participants and can initially be started only between people sharing an active group. The server compares the encrypted audience against current membership and fingerprints before accepting each new message. Former members cannot fetch subsequent group messages. Historical sender public keys remain available to current members for signature verification.

Background delivery uses a separate random capability whose digest is stored on M2. It permits encrypted writes only, expires no later than the originating M1 access token or 24 hours, and rechecks account status and membership. The associated short-lived M1 authorization is retained on M2 for that status check. Logout removes the local ticket and revokes the account's server tickets. After expiry, reopen Kokom to refresh authorization. Android/Background Sync timing is controlled by the OS.

This implementation uses signed OpenPGP envelopes and account keys. It does not claim to implement the reference's one-time-prekey protocol or forward secrecy. Existing chat history remains in its original tables and security model.

## Browser notifications

From encrypted chat, use the bell button and grant notification permission. VAPID keys persist in M2's database and are reused after restarts. Set `VAPID_SUBJECT` on Group to your deployment's contact URL or `mailto:` address. Push subscriptions are account scoped; only supported public push-provider hosts are accepted. Keep `/kokom-worker.js` and `/kokom-background.html` on the same frontend origin.

## Android

The Android project is in `apps/android`. It supports the same sign-in and screens, file selection/saving, microphone/camera permission prompts, consent-based foreground location sharing, a persistent encrypted-outbox JobScheduler job, and optional Firebase notifications. It does not store a password or recovery secret in Android preferences or job extras.

Install JDK 17 and Android SDK platform 35/build tools, or configure Android Studio. The wrapper pins Gradle 8.9 with Android Gradle Plugin 8.7.3. See [Android's compatibility guidance](https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes).

For a local Windows setup, keep Docker Desktop running and start the existing stack, including the frontend:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/start-local.ps1
```

Add `-Build` after source changes. This reuses `.local/stack.env` and existing local data. The frontend is at `http://localhost:5173`; its API routes reach the local gateway. The current laptop's saved gateway port is `28080`. Remote M1/M2/M3 addresses are separate and remain deferred until the laptops are connected.

For USB development, enable USB debugging and authorize this computer on your Android device. If needed, install the portable toolchain after accepting the SDK license, then build and connect:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-android.ps1 -AcceptAndroidLicense
powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1
powershell -ExecutionPolicy Bypass -File scripts/connect-android-local.ps1
```

The connection script uses the portable `adb` when available and reads the host ports from `.local/stack.env`. Pass `-Serial <device-serial>` if multiple devices are connected. Keep USB connected while using the debug APK; it loads the running local web app. Call media on a physical phone still requires verification.

For a release, set `JAVA_HOME`, `ANDROID_HOME`, `KOKOM_KEYSTORE`, `KOKOM_STORE_PASSWORD`, `KOKOM_KEY_ALIAS` and `KOKOM_KEY_PASSWORD`, then:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-android.ps1 -Origin https://your-kokom-host.example -Release
```

The debug APK was built successfully with the portable toolchain at `apps/android/app/build/outputs/apk/debug/app-debug.apk`. It loads the running local web app, so frontend updates appear after reloading. No physical Android device was connected during setup.

Release builds require HTTPS and your own signing keystore. The Android CI workflow also builds a development APK when run on GitHub.

### Native background push configuration

1. Add a Firebase Android app for package `dev.kokom.app`; put its `google-services.json` in `apps/android/app/`. That file is ignored by Git.
2. Configure M2 Group with `FIREBASE_PROJECT_ID` and `GOOGLE_APPLICATION_CREDENTIALS` pointing to your server-only Firebase service-account file. In Docker, mount it read-only and pass those variables to Group. Keep that credential off M1, the web bundle and the APK.
3. Rebuild Android, sign in, open encrypted chat and tap the bell. Grant Android notification permission. Kokom registers this device token with the authenticated M2 API.

The client and server use Firebase's official SDKs; see [Android setup](https://firebase.google.com/docs/cloud-messaging/android/get-started) and [server credentials](https://firebase.google.com/docs/admin/setup). Without Firebase configuration, the Android app can still use chat, calls, files and the outbox, while browser/PWA notifications use Web Push.

## Validation and remaining deployment checks

The web unit suite and desktop/mobile workspace browser suite cover existing service adapters, session behaviour, preferences, drafts, group creation and navigation. `services/group/test/secure-integration.test.mjs` exercises real PostgreSQL transactions, concurrent deduplication, ciphertext storage, membership removal, signed attachment verification, receipts, message deletion and ticket revocation. Set `SECURE_TEST_DATABASE_URL` to an isolated migrated test database to run it:

```powershell
pnpm.cmd --filter @kokom/web test
pnpm.cmd --filter @kokom/web test:workspace
pnpm.cmd --filter @kokom/web build
pnpm.cmd --filter @kokom/group test
pnpm.cmd --filter @kokom/group exec node --import tsx --test test/secure-integration.test.mjs
```

Run the last command from a context that resolves Group's `tsx`, or from `services/group` with path `test/secure-integration.test.mjs`. Never point integration tests at a production database.

Local two-browser testing against temporary PostgreSQL also verified encrypted group/private messaging, offline delivery after reconnect, recovery on a new browser and mobile layout, using a stub M1 identity dependency.

The full local Docker stack now starts with existing data and all migrations applied. Startup checks passed for all six APIs, private storage upload/CORS/thumbnail/download and call admission/end. Real browser checks passed for photo/text/voice sharing, group/member/history tools, expense workflows, logout protection, profile names and two-browser LiveKit audio/video. Encrypted group/private messaging and offline delivery also passed against the real local M1 and M2 services.

Still required on the actual deployment: apply M2 migrations on its laptop, connect M1/M2/M3 and verify cross-network LiveKit media, configure Firebase/Web Push on the final HTTPS origin, verify a real PRF passkey provider, sign the release APK, and test Android process-death delivery/location on a physical device. The local stack does not validate connectivity between the three laptops.
