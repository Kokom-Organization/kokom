# Shared local startup stack (Kokom v0.4)

Requires Docker Compose v2 with `include` support, Node 24+ and pnpm 9.15.0.
From the repository root:

```powershell
pnpm stack:up
pnpm stack:check
```

After startup, `pnpm smoke` runs the complete six-service demo. The web app is
available through Vite or the optional `docker-compose.web.yml` layer; see
[web setup](../apps/web/README.md) and [the demo checklist](DEMO.md).

The first command generates `.local/stack.env` with random development database,
LiveKit and seed credentials, builds all six services, and waits for startup.
Existing credentials are preserved. This directory is excluded from Git and
Docker builds. Open the file locally to find the password for the seeded
`alice@kokom.test`, `bob@kokom.test` and `admin@kokom.test` accounts. Changing
the seed password does not update existing database users.

## Boot order

1. PostgreSQL/PostGIS, Valkey, Floci and LiveKit become healthy.
2. `floci-init` creates the private `kokom-photos` bucket and browser upload CORS.
3. `key-init` prepares separate persistent Identity/Expense private/public volumes.
4. Six independent jobs run `prisma migrate deploy` in their own service images.
5. Identity's idempotent development seed creates users and default global rules.
6. The APIs start, respecting their real Identity/Group/Call dependencies.
7. Nginx starts after all six APIs report healthy.

Failures stay visible: APIs do not automatically restart in a crash loop.
Expense/Call healthchecks use `/ready`; the other APIs currently expose `/health`.
`stack:check` additionally exercises their database-backed routes and real peers.
The gateway's `/health` remains process liveness.

Before writing test data, `stack:check` waits up to 60 seconds for current API
readiness, probing inside the Compose network. This avoids relying on Docker's
cached health status while an upstream container is being replaced. Expense
readiness also waits for its actual Group/Identity business gRPC channels to
connect. Expense writes are never automatically retried by this validation.

The validation checks health, successful init jobs and zero restart counts, then
uses the gateway to reach all six APIs. It creates an expense, obtains a real
LiveKit token, ends the call, uploads a private photo to Floci, checks CORS,
waits for its BullMQ thumbnail and downloads it with a signed URL. It creates
unique test groups and retains their financial audit data; calls are ended and
confirmed photos deleted. `pnpm smoke` additionally covers two users, invite/join,
location/pins, settlements, events/RSVP, ringing and scoped admin rule propagation.

## Commands and persistent data

```powershell
pnpm stack:infra   # four infrastructure services plus bucket initialization
pnpm stack:logs
node scripts/stack.mjs ps
pnpm stack:down    # preserves databases, photo objects and key volumes
```

Direct Compose commands, after `node scripts/stack.mjs prepare`:

```powershell
docker compose --env-file .local/stack.env -p kokom-shared -f docker-compose.infra.yml up -d --wait
docker compose --env-file .local/stack.env -p kokom-shared up --build -d --wait
```

Use the same project name for infra-only and full-stack commands. Stop older
stacks occupying the default ports, or use the overrides below. The helper never
stops another project's containers. Laptop Compose files remain available for
the three-machine workflow.

| Component          | Default host address                | Override                                                                      |
| ------------------ | ----------------------------------- | ----------------------------------------------------------------------------- |
| Gateway            | `http://127.0.0.1:8080`             | `GATEWAY_PORT`, `GATEWAY_BIND_ADDR`                                           |
| PostgreSQL/PostGIS | `127.0.0.1:5433`                    | `POSTGRES_PORT`                                                               |
| Valkey             | `127.0.0.1:6379`                    | `VALKEY_PORT`                                                                 |
| Floci              | `http://s3.localhost.floci.io:4566` | `FLOCI_BIND_ADDR`, `AWS_ENDPOINT_URL`                                         |
| LiveKit signaling  | `ws://127.0.0.1:7880`               | `LIVEKIT_HTTP_PORT`, `LIVEKIT_PUBLIC_URL`                                     |
| LiveKit media      | TCP 7881, UDP 50000–50020           | `LIVEKIT_TCP_PORT`, `LIVEKIT_UDP_START`, `LIVEKIT_UDP_END`, `LIVEKIT_NODE_IP` |

Set `STACK_PROJECT` to isolate a project. `COMPOSE_PARALLEL_LIMIT=2` reduces
build memory usage. When changing LiveKit ports, also set `LIVEKIT_PUBLIC_URL`
and the advertised node IP to addresses clients can reach.

Port overrides can be saved in `.local/stack.env`. The helper loads them for
both startup and validation; explicit shell environment variables take precedence.
For example, when older development stacks occupy the default ports, append:

```dotenv
POSTGRES_PORT=25433
VALKEY_PORT=26379
GATEWAY_PORT=28080
LIVEKIT_HTTP_PORT=27880
LIVEKIT_PUBLIC_URL=ws://127.0.0.1:27880
LIVEKIT_TCP_PORT=27881
LIVEKIT_UDP_START=51000
LIVEKIT_UDP_END=51020
```

Then use the normal `pnpm stack:up` and `pnpm stack:check` commands. The gateway
in this example is `http://127.0.0.1:28080`. If startup fails, resolve that failure
before running `stack:check`; validation requires all services to be healthy.

## Floci and photo compatibility

The official Floci image's health probe gates initialization. Emulator state
persists in a named volume. S3 authorization enforcement is enabled; the init job
keeps bucket-owner-enforced ownership and sets public-access blocking. CORS permits PUT/GET/HEAD from the
exact origins in `GATEWAY_CORS_ORIGINS`. Initialization is restricted to the local
Floci service and never deletes existing objects. Emulator credentials are `test`.

The default S3 hostname resolves to loopback on the host and is also a Floci
network alias inside Compose. The same signed URL can therefore work inside
and outside Docker without rewriting its signature. Host clients require DNS
access to the public `localhost.floci.io` wildcard domain. For LAN clients, set
`AWS_ENDPOINT_URL=http://<laptop-LAN-IP>:4566`, bind `FLOCI_BIND_ADDR` to that
interface, and add the frontend's exact origin to `GATEWAY_CORS_ORIGINS`.
Use a trusted private LAN only.

Group's existing `MINIO_*` settings point its S3 adapter at Floci. M2-GRP-04's
optional AWS endpoint/credentials and IAM migration remains separate. Mailpit is
optional and is not needed to start this backend stack.

## CI and production handoff

`startup-stack.yml` builds, boots and validates the complete stack, then repeats
startup and validation against retained volumes. It removes only its disposable
CI project and volumes afterward. `grpc-tests.yml` checks shared gRPC formatting,
types and tests, plus pinned Buf lint and descriptor compilation. Buf's documented
exceptions preserve the existing published proto paths and message names.

This is for development and CI. M4 must use real AWS S3/IAM, managed secrets,
restricted database roles, TLS, private networking and backups in production.
Never publish Floci or reuse the development seed in production.

## Validation record

Verified locally on 2026-12-25:

- All six Dockerfiles built; infrastructure-only and complete startup succeeded.
- All 11 long-running containers were healthy with zero restarts; all nine
  initialization/migration/seed jobs exited successfully.
- The real gateway/API, LiveKit and Floci upload/CORS/privacy/thumbnail/download
  checks passed before and after a cold restart with retained volumes.
- Database counts and the Identity public-key fingerprint matched across restart.
- All 10 real Nginx gateway tests passed, including two-replica polling/upgrades
  and malformed second-replica address rejection.
- Shared gRPC typechecking and all four tests passed; Buf lint and descriptor
  compilation passed. The new workflows require a pushed PR or manual run for
  GitHub-hosted confirmation.

Configuration references: [Floci Docker and persistence](https://github.com/floci-io/floci/blob/main/docs/configuration/docker-compose.md),
[Floci S3 authorization](https://github.com/floci-io/floci/blob/main/docs/services/s3.md),
and [Buf lint configuration](https://buf.build/docs/lint-configuration/).
