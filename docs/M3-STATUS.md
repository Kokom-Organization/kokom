# M3 implementation and validation

Updated 26 December 2026. Scope follows section 13 of `KOKOM-SPEC.pdf` v0.4.
The code is on `feature/m3-completion`. New changes still require a pushed CI
run and team review before their tasks can be marked merged/done.

| Task      | Implementation                                                                                                                                                                                                             |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M3-SH-01  | Shared web shell, gateway API clients, login/logout, tab-scoped session persistence, serialized token refresh, protected/admin routes and account-specific query caches; common helpers and working fake/token/fixture CLI |
| M3-SH-02  | Expense/Call schemas and shared contracts already present; web and shared-package CI added alongside the existing service/proto checks                                                                                     |
| M3-EXP-01 | Expense list, equal/exact/percentage creation, edit/history/delete, balances, simplified repayments, settlements and pagination in demo mode                                                                               |
| M3-CAL-01 | Call history, incoming-call banner, join screen, participant tiles and media controls; demo mode explicitly avoids live capture                                                                                            |
| M3-GW-01  | Existing development gateway, routing, CORS, rate limits and laptop-3 configuration                                                                                                                                        |
| M3-EXP-02 | Existing integer-cent ledger, deterministic splits, balances, simplification, settlement idempotency, audit history, retained financial membership and durable notifications                                               |
| M3-CAL-02 | Existing LiveKit backend, scoped tokens, admissions, limits, expiry, webhook recovery, ringing and Event gRPC; two-browser media acceptance now provided                                                                   |
| M3-INT-01 | Real gateway integration for new screens and `pnpm smoke` covering the complete six-service demo                                                                                                                           |
| M3-TST-01 | Generated money-conservation/repayment properties, existing admission/limit tests, session race tests, browser lifecycle/payment-retry tests and demo checklist                                                            |
| M3-INF-01 | Existing shared infrastructure/init/migration/seed startup; optional non-root web image and Compose layer added                                                                                                            |
| M3-GW-02  | Existing pin routing, private LiveKit webhook exclusion and multi-replica WebSocket affinity                                                                                                                               |
| M3-CI-01  | Existing gRPC/Buf workflows plus new web/common/testing checks and browser/full-demo steps in startup CI                                                                                                                   |

## Local verification

- Shared startup acceptance passed against the running real stack: all six APIs,
  healthy containers without restarts, completed init jobs, private Floci upload,
  CORS, thumbnail/download and LiveKit token/end.
- Complete demo smoke passed: two fresh users, group invitation/join, shared
  location/pin, private photo/thumbnail, balanced expense, idempotent repayment,
  event/RSVP, Event-to-Call gRPC, ringing and live organization-scoped admin rules.
  The script restores its rule and cleans up calls, location, pins, photos and events.
  It retains test accounts/groups and financial audit records in development.
- Expense: 59 unit/API tests passed, including 500 generated split/ledger cases
  covering permutation invariance, cent conservation and suggested repayments.
- Call: all 8 unit/API/gRPC tests passed.
- Web: 24 unit/client/session/demo tests passed. Browser acceptance passed expense
  creation in all three modes, edits/history, deletion, reload, route protection
  and replay of a committed payment after a dropped HTTP acknowledgement.
- Two independent Chromium contexts exchanged real LiveKit audio/video using
  synthetic devices, exercised mute/leave/end and verified persisted call state.
- Common and Testing: 4 tests passed, including middleware error/redaction,
  pagination, fake JWKS, admin-role token CLI and real gRPC interoperability.
- Frontend production build and non-root Docker image built; web health passed.

The backend's previously pending [Expense real-service acceptance workflow
passed for 3480480](https://github.com/Kokom-Organization/kokom/actions/runs/51890039198).
The [shared startup workflow also passed](https://github.com/Kokom-Organization/kokom/actions/runs/51890039211).
These are existing backend runs, not results for this unpushed frontend change.

## Run it

Follow [web setup](../apps/web/README.md), [startup](STARTUP.md) and
[the demo checklist](DEMO.md). Reproduction commands:

```powershell
pnpm stack:up
pnpm stack:check
pnpm smoke
pnpm --filter @kokom/web test
pnpm --filter @kokom/web test:e2e
pnpm --filter @kokom/web build
pnpm test:shared
```

## External completion gates

M1/M2 review and merge remain team actions. A three-laptop LAN demonstration and
physical microphone/camera quality check require those devices and network.
Browser media tests verify synthetic streams locally; they do not establish WAN
quality, TURN reachability or the specification's deployment capacity targets.

M4 owns actual deployment: domain/TLS, production credentials, private networking,
AWS S3/IAM, LiveKit/TURN/firewalls, backup scheduling, alert routing and hosting
capacity. See the existing [Expense operations runbook](../services/expense/PRODUCTION.md)
and [Call deployment notes](../services/call/README.md). No production environment
has been provisioned or certified by these local checks.
