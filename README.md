# kokom-v1

Start the complete v0.4 development backend with `pnpm stack:up`, then verify it
with `pnpm stack:check`. See [the shared startup guide](docs/STARTUP.md) for boot
order, credentials, ports, Floci, persistent volumes and CI.

Run `pnpm --filter @kokom/web dev` for the web app (port 5173), and `pnpm smoke`
for the complete six-service demo. See [web setup](apps/web/README.md) and
[M3 completion status](docs/M3-STATUS.md).
