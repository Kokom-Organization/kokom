# Development gateway (M3)

For multiple replicas, each `GATEWAY_*_ADDR` accepts comma-separated
`hostname:port` entries without spaces. For example,
`GATEWAY_IDENTITY_ADDR=identity-a:4001,identity-b:4001` and
`GATEWAY_LOCATION_ADDR=location-a:4002,location-b:4002`.
Identity and Location use `ip_hash` so Socket.IO polling and WebSocket upgrades
stay on the same replica. Other upstreams use round robin. Docker DNS updates
still work, and every address is validated before rendering Nginx configuration.
The gateway uses the real peer IP; client-supplied forwarding headers cannot
choose an affinity identity. Clients behind one NAT can share a replica.
Sticky sessions do not provide cross-replica event broadcasts: M1's Socket.IO
services still need a shared adapter for broadcasting across processes.
Tests exercise polling and actual polling-to-WebSocket upgrades against two
running replicas for both `/ws/rules` and `/ws/location`.

Nginx exposes the application's HTTP API and Socket.IO endpoints at `http://localhost:8080`. The gateway forwards the original path, query, method, body, bearer token and idempotency key. Each backend continues to verify authentication and permissions.

## Start the gateway

From the repository root:

```powershell
pnpm gateway:dev
```

The gateway runs independently of backend startup order. Its default addresses reach services running on this computer through Docker's `host.docker.internal`:

| Service  | Default HTTP address        | Gateway routes                                                                                                               |
| -------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Identity | `host.docker.internal:4001` | `/.well-known/jwks.json`, `/api/auth`, `/api/users`, `/api/rules`, `/api/reports`, Identity `/api/admin` routes, `/ws/rules` |
| Location | `host.docker.internal:4002` | Group location and pins, `/api/pins`, `/ws/location`                                                                         |
| Group    | `host.docker.internal:4003` | Groups, members, invites, photos, notifications, admin groups                                                                |
| Event    | `host.docker.internal:4004` | Group events, `/api/events`                                                                                                  |
| Expense  | `host.docker.internal:4005` | Group expenses, balances and settlements, `/api/expenses`                                                                    |
| Call     | `host.docker.internal:4006` | Group calls, `/api/calls`                                                                                                    |

Nested resource routes are matched before the generic Group routes. Socket.IO supports both HTTP polling and WebSocket upgrades; paths, query parameters and handshake authentication are preserved. LiveKit uses its separately advertised signaling and media endpoints, and photo uploads use their presigned storage URLs.

Copy `.env.example` to `.env` for custom addresses and browser origins, then run:

```powershell
docker compose --env-file gateway/.env -p kokom-gateway-dev -f gateway/compose.yml up --build -d
```

On PowerShell systems that block `pnpm.ps1`, use `pnpm.cmd` for the pnpm commands in this guide.

For cross-laptop integration, set Identity/Location to Laptop 1's LAN address and Group/Event to Laptop 2's. Expense/Call normally remain on Laptop 3. Use `hostname:port` or `IPv4:port`, without a scheme or path. For services in containers, use published host ports or attach the gateway to their network and configure their Docker DNS names.

The default published address is loopback. Set `GATEWAY_BIND_ADDR=0.0.0.0` when other laptops need to reach it, and add the exact frontend origins to `GATEWAY_CORS_ORIGINS`, comma-separated without spaces. Restart/recreate the container after changing configuration. Backends running natively must listen on an address reachable from Docker and be allowed through the local firewall.

## Web app

Set these values in the web app's local environment and restart Vite:

```dotenv
VITE_API_MODE=real
VITE_GATEWAY_URL=http://localhost:8080
VITE_IDENTITY_URL=
VITE_LOCATION_URL=
```

For a browser on another computer, replace localhost with Laptop 3's IP and allow that browser's frontend origin in the gateway. The default CORS allowlist covers `http://localhost:5173` and `http://127.0.0.1:5173`.

## Browser policy, limits and errors

- Exact CORS origins are validated at startup. Preflight is answered locally with the supported methods and headers, including Authorization and Idempotency-Key. Backend wildcard CORS headers are replaced by the gateway policy. CORS complements backend authentication; API tools can call without an Origin header.
- A new UUID request ID is generated for every request, forwarded to the service and returned as `X-Request-Id`. Supplied client IDs and forwarded client-IP headers are replaced at the edge. Expense now preserves valid forwarded request IDs too.
- Each gateway instance limits API requests to 30 per second per source IP, with a burst of 60. Login, signup and refresh additionally allow 10 per minute with a burst of five. These values are configurable in `.env.example`. Rejections return 429, `RATE_LIMITED`, a request ID and Retry-After.
- Gateway request bodies are limited to 1 MiB; a service may apply a smaller limit. Photo binary uploads go to the presigned storage endpoint.
- Connection, body and proxy timeouts are bounded. Socket.IO connections use a longer read timeout. The gateway never automatically retries upstream requests.
- Structured access logs include route, status, duration, upstream and request ID. Query strings, tokens and bodies are omitted. Application error statuses and JSON bodies pass through. Gateway failures also use the shared JSON error envelope.
- Only the documented API and Socket.IO routes are proxied. `/webhooks/livekit`, metrics, service readiness endpoints and gRPC remain private. `/health` checks the gateway process; it can return 200 while an upstream is unavailable. Unavailable upstreams return JSON 502/503/504 errors.

Backend rate limiting sees the proxy's address unless the service explicitly trusts the gateway. M1/M2 should configure trusted proxy addresses for their rate limiters once direct backend access is restricted. Production forwarding trust must use the deployed proxy/network topology rather than accepting arbitrary forwarded headers.

## Laptop 3 infrastructure

`docker-compose.laptop3.yml` combines this gateway with M3's PostgreSQL (5433), Valkey (6379) and LiveKit (7880/7881 and UDP 50000–50020). Supply the optional infrastructure variables in `gateway/.env`: a PostgreSQL password, a LiveKit key and a secret of at least 32 characters. For LAN media, configure the reachable `LIVEKIT_NODE_IP` and Call's `LIVEKIT_PUBLIC_URL`.

```powershell
docker compose --env-file gateway/.env -p kokom-laptop3 -f docker-compose.laptop3.yml up --build -d
```

Use one local infrastructure stack at a time: the service-local Compose files and Laptop 1/2 files may already occupy those ports. This command provisions infrastructure; Expense and Call run natively with their respective service environment files, migrations and schemas (`?schema=expense` and `?schema=call`). Their gRPC connections to Identity and Group use the configured service addresses directly.

For this setup, configure native Call with `LIVEKIT_URL=http://127.0.0.1:7880`, an appropriate public WebSocket URL, and the same LiveKit credentials as the server. The default webhook points to native Call on the host at port 4006. The gateway deliberately does not publish that webhook route.

## Checks and smoke test

```powershell
pnpm --filter @kokom/gateway check
pnpm test:gateway
pnpm smoke:gateway
```

The integration suite builds real Nginx and isolated HTTP/Socket.IO backend fixtures. It verifies route precedence across all six services, path and header forwarding, CORS, both Socket.IO transports, body limits, upstream failures, rate limits, DNS recovery and rejection of unsafe configuration. It removes its uniquely named containers and network afterward. Docker and Node 24+ are required.

The smoke command checks gateway liveness and real Identity JWKS. Set `ACCESS_TOKEN` to a real Identity token to check Identity and Group. Set `GROUP_ID` to a group the caller currently belongs to for read-only checks across all six services. This is a gateway smoke check, not the full signup-to-call demo flow.

The gateway API contract is [openapi/openapi.yaml](../openapi/openapi.yaml). It references service-owned schemas rather than duplicating their definitions. WebSocket authentication remains the Socket.IO `auth.accessToken` handshake documented by Identity and Location.

View logs and stop the standalone gateway:

```powershell
docker compose -p kokom-gateway-dev -f gateway/compose.yml logs --tail 50 gateway
pnpm gateway:stop
```

## M4 deployment handoff

This is the HTTP development configuration from the M3 specification. Production needs a domain and TLS termination, private backend networking, the actual frontend origin allowlist, trusted proxy addresses, deployment-specific limits and capacity tests. Multiple backend replicas can be added to the existing upstream groups; rate limits here are local to each gateway instance. LiveKit media/TURN and presigned storage connectivity require their own deployment configuration.

The image pins Nginx 1.30.9. The official image renders the validated template at startup; `nginx -t` checks the resulting configuration. Docker DNS allows backends to start later or receive new addresses without restarting the gateway. See Nginx's [upstream documentation](https://nginx.org/en/docs/http/ngx_http_upstream_module.html) for resolver and replica behavior.
