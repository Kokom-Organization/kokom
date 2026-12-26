# Audio and video calls through the shared ngrok app

The ngrok URL forwards the web UI and HTTP APIs. LiveKit signaling and WebRTC media use a separate connection; publishing the UI alone does not publish a local LiveKit server. An HTTPS page cannot use an insecure `ws://` call endpoint, and a teammate's `127.0.0.1` points at their own laptop.

## LiveKit Cloud configuration

Create a project at <https://cloud.livekit.io/> and obtain its project URL, API key and API secret from the project settings. Keep the secret on the backend only. Enter these in ignored `.local/livekit-cloud.env` using `services/call/livekit-cloud.env.template`:

```dotenv
CALL_LIVEKIT_URL=https://YOUR_PROJECT.livekit.cloud
CALL_LIVEKIT_PUBLIC_URL=wss://YOUR_PROJECT.livekit.cloud
CALL_LIVEKIT_API_KEY=YOUR_API_KEY
CALL_LIVEKIT_API_SECRET=YOUR_API_SECRET
```

Use `https://` for backend room management and `wss://` for the browser. Both addresses must belong to the same project as the API credentials. Then run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/use-livekit-cloud.ps1
```

This recreates only the local shared stack's Call service using `docker-compose.livekit-cloud.yml`. It retains the PostgreSQL databases, local infrastructure keys, account/group data and ngrok gateway settings. It waits for the Call service to authenticate to the Cloud project and become healthy. Do not run the generic stack command without this override later, because that would restore the local LiveKit configuration.

## Test

1. Refresh the same ngrok app link in both browsers.
2. Open the same group, go to Calls, select **Enable video for this call**, and start a **new** call. Old rooms may belong to the earlier local LiveKit server.
3. Starting a call connects the caller. The other member receives an **Incoming group call** popup and can **Answer call** or **Decline**. Answer connects directly; it does not require another Join room click.
4. Starting or answering enables the microphone after browser permission. The camera stays off: click **Camera off** (Enable camera) to turn it on. Opening a room URL directly still offers a manual Join room button without automatically enabling devices.
5. If the browser blocks sound autoplay, click **Enable sound**. Verify video and speech in both directions. Use headphones when testing two devices nearby to avoid feedback.
6. Test mute, camera off, leave, rejoin and End for everyone.

An audio-only call cannot publish a camera track. Start a video call to use video. The original room's server-issued permissions always take precedence over URL query parameters or later call-start choices.

## Incoming alerts

Keep Kokom open in a browser tab. Incoming notifications are checked every three seconds and verified against the live call history before showing a popup. History is ordered by creation time, then ID, so a new call remains on the first page even after many older calls. Alerts expire after 60 seconds; ended, expired, already-joined and dismissed calls do not ring. The popup has Answer, Decline and Silence ringing controls, keyboard focus handling, and a reduced-motion layout. Decline marks only the recipient's notification read and never ends the group's call.

The ringtone is a locally generated, non-musical double beep. It stops when answered, declined, silenced, expired or when the call ends. A tab's first interaction unlocks sound where permitted; click **Enable call alerts** or **Enable ringing sound** if the browser blocks playback. Desktop notifications are optional and permission is requested only from the explicit Enable call alerts button. When supported and allowed, a background tab shows a desktop notification that brings the user back to Kokom.

This is not a push-notification service: a closed browser cannot receive these alerts, and mobile browsers may suspend background tabs. No microphone is opened merely to play a ringtone or display an incoming call.

## Webhooks

For prompt attendance updates, configure the LiveKit project's signed webhook endpoint as:

```text
https://YOUR_NGROK_HOST/api/calls/livekit/webhook
```

Select the same API key used by the Call service as the webhook signing key. The public endpoint verifies the raw request body and LiveKit signature before accepting an event; it does not use Kokom user login. The existing private `/webhooks/livekit` endpoint remains available for local LiveKit. Update the dashboard webhook URL if ngrok's hostname changes. The Call worker also reconciles attendance through the room API.

## Troubleshooting

- `Remote calls are not configured yet`: the token still contains a private/insecure media URL; reapply the Cloud configuration.
- Call service unhealthy: check project URL, API key and secret locally. Never paste a secret in an issue, screenshot or chat. Rotate exposed secrets in the project dashboard and update the ignored file.
- Microphone/camera blocked: allow permissions for the HTTPS ngrok site. Check OS privacy settings and whether another application is using the device.
- Signaling succeeds but media times out: some networks restrict WebRTC. LiveKit Cloud supports TURN/TLS fallback; confirm the network allows its Cloud/TURN endpoints on TCP 443.

References: [LiveKit ports](https://docs.livekit.io/transport/self-hosting/ports-firewall/), [Cloud firewall requirements](https://docs.livekit.io/deploy/admin/firewall/).

Validated with two independent Chromium contexts using synthetic microphone/camera input: Cloud connection, both video tracks rendered, remote audio playing, mute, leave and end-for-everyone. The public ngrok browser test also checks repeated ringtone pulses, Decline without ending the call, one-click Answer with microphone enabled, and automatic popup/ringtone cancellation when the caller hangs up. The web build and 28 web tests passed. The earlier 8 Call service tests passed; signed webhooks accept valid payloads and reject tampering on both route aliases.
