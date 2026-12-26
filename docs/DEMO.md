# M3 demo checklist

Start the shared development backend and the web app using [web setup](../apps/web/README.md).
Use two browser profiles with separate sessions. The seeded development accounts
are `alice@kokom.test`, `bob@kokom.test` and `admin@kokom.test`; find their local
password in `.local/stack.env` without copying it into screenshots or commits.

1. Log in as Alice and Bob in separate profiles. Create a group as Alice, create
   an invite for Bob and accept it as Bob. Confirm the shared membership list.
2. Open the group's Map. Explicitly allow location sharing, confirm the other
   browser sees it, add a meeting pin, then stop sharing.
3. Upload a photo, wait for its thumbnail, and view/download it as the other
   member. Confirm the upload uses a signed URL rather than public bucket access.
4. Open Expenses. Add an equal split, an exact-amount split and a percentage
   split. Try an invalid sum and confirm it is rejected. Show saved shares,
   edit one expense, inspect the prior version, then delete an expense with
   the confirmation control.
5. Show balances and suggested repayments. Record a payment as its actual
   sender, confirm it appears once in history and inspect updated balances.
   Recorded payments track money already paid; this app does not send money.
6. Create an event, RSVP from the other account and use Call the Group. In the
   second browser, follow the incoming-call banner and join the ongoing call.
7. Join with devices off. Enable microphones, test hearing each other, enable
   cameras for a video call, mute, switch camera off, leave and rejoin. End the
   call for everyone and verify attendance/history. Audio-only calls must not
   offer a camera control.
8. As Admin, change a feature rule for a dedicated demo organization. Confirm
   enforcement without a service restart, then restore the original value.
9. Reload while logged in, confirm the session survives, then log out and
   confirm protected pages redirect to login. A regular user must not open
   admin pages. Test a narrow mobile viewport and keyboard navigation.

Automated equivalents:

```powershell
pnpm stack:check
pnpm smoke
pnpm --filter @kokom/web exec playwright install chromium
pnpm --filter @kokom/web test:e2e
```

The smoke script accepts `SMOKE_GATEWAY_URL`, `SMOKE_ADMIN_EMAIL` and
`SMOKE_ADMIN_PASSWORD` for a configured development gateway on another laptop.
Browser tests use `SMOKE_GATEWAY_URL`; set `WEB_BASE_URL` when testing an already
running frontend or the Docker image. Otherwise Playwright starts its own web
server on 5173 and requires that port to be free. It respects the normal gateway
authentication rate limit and never weakens it for tests.

For LAN media, browsers need HTTPS (localhost is the local-development exception),
a browser-reachable LiveKit public URL, the advertised media IP and open media
ports. M4 configures production WSS/TURN/TLS. Run this checklist across the actual
three laptops before calling LAN integration complete.
