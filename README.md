# kokom-v1

The messenger workspace, encrypted/private chat, Android app and deployment steps are documented in [the reference build guide](docs/REFERENCE-BUILD.md). The existing TypeScript backend and M1/M2/M3 ownership remain in place.

The interface redesign and verification coverage are documented in [the UI guide](docs/UI-REDESIGN.md). Start the full local app with `powershell -ExecutionPolicy Bypass -File scripts/start-local.ps1` and open `http://localhost:5173`. Add `-Build` after source changes.

Start the complete v0.4 development backend with `pnpm stack:up`, then verify it
with `pnpm stack:check`. See [the shared startup guide](docs/STARTUP.md) for boot
order, credentials, ports, Floci, persistent volumes and CI.

Run `pnpm --filter @kokom/web dev` for the web app (port 5173), and `pnpm smoke`
for the complete six-service demo. See [web setup](apps/web/README.md) and
[M3 completion status](docs/M3-STATUS.md).
