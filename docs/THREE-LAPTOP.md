# Three-laptop integration

Current development address book:

| Owner | IP               | Services                                                                                   |
| ----- | ---------------- | ------------------------------------------------------------------------------------------ |
| M1    | `10.162.244.48`  | Identity HTTP 4001 / gRPC 5001; Location HTTP 4002                                         |
| M2    | `10.162.244.125` | Group HTTP 4003 / gRPC 5003; Event HTTP 4004                                               |
| M3    | `10.162.244.174` | Expense HTTP 4005 / gRPC 5005; Call HTTP 4006 / gRPC 5006; gateway 8080; LiveKit 7880/7881 |

## M3 setup

To let M1 and M2 open M3's UI, set `WEB_BIND_ADDR=0.0.0.0` in `gateway/.env`.
Add `http://10.162.244.174:5173`, `http://10.162.244.48:5173` and
`http://10.162.244.125:5173` to `GATEWAY_CORS_ORIGINS` alongside the localhost origins.
Recreate `gateway` and `web`, then other laptops open **http://10.162.244.174:5173**.
`localhost` always means the laptop running the browser. The shared Docker UI uses its
own origin for API calls; a separately running Vite frontend must set
`VITE_GATEWAY_URL=http://10.162.244.174:8080` and restart Vite.

`INTERNAL (0)` at login means the browser did not receive an HTTP response. Check the
failed request URL and browser console for connection, CORS, malformed URL or HTTPS/HTTP
blocking errors. Check M1's `http://10.162.244.48:4001/health` from M3. Identity now
requires `DATABASE_URL`; if it fails startup, configure PostgreSQL and run its migrations
instead of registering the account again. See [data persistence](DATA-PERSISTENCE.md).

The local `services/expense/.env`, `services/call/.env` and `gateway/.env`
contain the current addresses and development credentials. Do not put the
backslashes from escaped chat text into dotenv files. These are valid lines:

```dotenv
IDENTITY_JWKS_URL=http://10.162.244.48:4001/.well-known/jwks.json
IDENTITY_GRPC_ADDR=10.162.244.48:5001
GROUP_GRPC_ADDR=10.162.244.125:5003
AUTH_ALLOW_TEST_KEY=false
GRPC_TLS_ENABLED=false
```

Call also uses:

```dotenv
LIVEKIT_URL=http://127.0.0.1:7880
LIVEKIT_PUBLIC_URL=ws://10.162.244.174:7880
LIVEKIT_NODE_IP=10.162.244.174
```

These URLs describe native execution on M3. The integration Compose file
overrides private database/cache/LiveKit addresses with container DNS names.
Browsers receive the LAN LiveKit URL; its webhooks go to the Call container.

```powershell
docker compose --env-file gateway/.env -p kokom-m3-lan -f docker-compose.m3-lan.yml up --build -d --wait --wait-timeout 180
```

This stack has its own PostgreSQL/Valkey volumes, with native access on loopback
ports 25435 and 26385. Existing shared-stack ledger data is retained separately.
Expense/Call use schemas `expense` and `call`. Migrations finish before the APIs
start. The browser opens **http://localhost:5173**, which proxies through this
stack's gateway to M1, M2 and M3. The older `kokom-shared-web-1`,
`kokom-gateway-dev-gateway-1` and `kokom-call-dev-livekit-1` must be stopped while
these host ports are in use. No volume deletion is needed.

For Vite instead, `apps/web/.env.local` uses real mode and gateway
`http://127.0.0.1:8080`. Stop this stack's `web` service before starting Vite on 5173.

## M1 settings

Location must reach the real Identity and Group servers:

```dotenv
IDENTITY_JWKS_URL=http://10.162.244.48:4001/.well-known/jwks.json
IDENTITY_GRPC_ADDR=10.162.244.48:5001
GROUP_GRPC_ADDR=10.162.244.125:5003
AUTH_ALLOW_TEST_KEY=false
GRPC_TLS_ENABLED=false
```

Services need to listen on the LAN interface, not only `127.0.0.1`.

## M2 settings

Group and Event use M1's real Identity:

```dotenv
IDENTITY_JWKS_URL=http://10.162.244.48:4001/.well-known/jwks.json
IDENTITY_GRPC_ADDR=10.162.244.48:5001
AUTH_ALLOW_TEST_KEY=false
GRPC_TLS_ENABLED=false
```

Event additionally needs:

```dotenv
GROUP_GRPC_ADDR=10.162.244.125:5003
CALL_GRPC_ADDR=10.162.244.174:5006
```

Use the shared Group contract with `GetFinancialAccess` and `NotifyExpense`,
and deploy its financial-access/notification-receipt migration.

For durable Expense notifications, copy **only** M3's
`.local/m3-lan-keys/expense-public.pem` onto M2. Add its actual M2 filesystem path
to Group's comma-separated `EXPENSE_SERVICE_PUBLIC_KEY_FILES` and restart Group.
M3's private service key stays on M3. Without this trust, financial writes can
commit but their background notifications remain pending and retry.

Photo storage must be reachable from both the M3 browser and M2's worker:

```dotenv
AWS_ENDPOINT_URL=http://10.162.244.125:4566
FLOCI_BIND_ADDR=0.0.0.0
S3_CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Use these with M2's existing bucket/region/development credentials and rerun its
Floci bucket/CORS initialization after changes. Do not return `localhost`,
`floci` or `s3.localhost.floci.io` URLs to another laptop's browser. Existing
presigned URLs cannot be edited; request new URLs after updating storage config.

## Check the integration

This is the pre-DevOps testing stage. The three laptops are the integration
environment; a cloud deployment is not required. Keep them on the same reachable
LAN and keep the relevant APIs, databases, cache and media server running.

For a manual call between two laptops, run the frontend locally on M1 and M2.
On each of those laptops set `apps/web/.env.local` to:

```dotenv
VITE_API_MODE=real
VITE_GATEWAY_URL=http://10.162.244.174:8080
VITE_IDENTITY_URL=
VITE_LOCATION_URL=
```

Then run `pnpm --filter @kokom/web dev` and open `http://localhost:5173` on that
laptop. M3 already has the Docker web app on localhost:5173 and does not need a
second frontend process. Every browser uses M3's gateway and the same shared
backend data. Serving each browser from localhost also permits microphone,
camera and location permission prompts during local testing.

Use different accounts in the two browsers. Register/login, create a group,
invite and join, share location, upload a photo, add expenses/settlements, create
an event/RSVP, and join the same call. Verify that both browsers see the expected
changes. Record results and fix failures before the DevOps handoff.

```powershell
node scripts/lan-check.mjs
$env:WEB_BASE_URL = 'http://127.0.0.1:5173'
$env:SMOKE_GATEWAY_URL = 'http://127.0.0.1:8080'
pnpm --filter @kokom/web test:e2e
```

The checker creates uniquely named development users and a group, exercises all
six services, and reports independent failures instead of stopping after the
first feature failure. It tests Event-to-Call gRPC, real financial access,
settlement retries, location, private photos and Expense notification delivery.
It cleans up calls, pins, photos and sharing, cancels its event, and retains
financial audit records. Reports are saved to `.local/m3-lan-report.json`.
Development login details are in `.local/m3-lan-accounts.json`; never commit them.
The test requires the feature rules used by the test organization to be enabled.

Use [the manual demo checklist](DEMO.md) for microphone/camera/device testing.
Test the browser on localhost or an HTTPS origin so device permissions work.

## LAN connectivity

Allow the service ports above through each laptop's firewall for the team's LAN
addresses. M2's storage additionally needs TCP 4566. M3's media needs TCP 7881
and UDP 50000–50020, alongside signaling on TCP 7880. Keep PostgreSQL and Valkey
on loopback/private Docker networking. Restart services after changing `.env`.

This configuration uses development HTTP/gRPC. Production TLS, domains, secrets,
S3/IAM and network configuration remain M4's deployment work.

## Integration findings — 26 December 2026

The latest run passed **19 checks**, failed **5**, and skipped **0**. Group
creation and invitation/join now pass, as do expenses, balanced settlements,
Event creation/RSVP, Event-to-Call gRPC and ringing. Remaining failures are
location sharing, meeting pins, a direct Call start through the gateway, the
photo path, and durable Expense notification delivery. The current request IDs
and results are in `.local/m3-lan-report.json`.

The initial Group failure below is historical; it no longer blocks group
creation. Retest the five remaining failures before handing the build to DevOps.

M3's containers are healthy and listening on the required LAN ports. M1's
Identity/Location and M2's Group/Event HTTP listeners are reachable. M1 signup,
login, profile, effective rules, `GetUser` and `GetEffectiveRules` gRPC passed.
The gateway publishes the same JWKS as M1.

The first full run passed 10 checks, failed Group creation, and skipped 11
dependent checks. At that time M2's Group service returned HTTP 500 for
database-backed reads as well as creation, directly and through the gateway:

| Request                                         | M2 request ID                          |
| ----------------------------------------------- | -------------------------------------- |
| `POST /api/groups`                              | `c575e9d4-a004-4eb6-8d2e-aeff4c8c7e6c` |
| `GET /api/groups?limit=1` directly on M2        | `af091936-1fca-4a8e-ba72-3d1900540bdd` |
| `GET /api/notifications?limit=1` directly on M2 | `68143d7f-b41d-47a1-bc5d-2b0c0b9bfa85` |

For that class of Group failure, inspect the server-side error and verify its
PostgreSQL connection, schema, permissions and migration status. A read-only
migration check from M2's checkout is:

```powershell
pnpm --filter @kokom/group exec prisma migrate status
```

If migrations are pending on the intended development database, apply them:

```powershell
pnpm --filter @kokom/group db:deploy
pnpm --filter @kokom/event db:deploy
```

Restart the relevant M2 services after repairing configuration, then rerun
`pnpm test:lan` on M3. The HTTP 500 response hides the internal exception, so the
exact cause is not established until M2 provides its server log.

M2's Floci TCP port 4566 is also unreachable from M3. Check its binding/firewall
and browser-facing storage URL as described above before photo integration.
Browser Expense/Call acceptance has not been rerun against this LAN setup yet,
because it depends on successful M2 group creation.
