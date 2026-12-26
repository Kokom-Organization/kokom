# Share the local test app with ngrok

Use the complete local stack on port 5174. This avoids depending on M1/M2 laptop connectivity: all six APIs and the PostgreSQL databases run on M3. Its accounts are separate from the three-laptop environment at port 5173.

1. Open the [ngrok token dashboard](https://dashboard.ngrok.com/get-started/your-authtoken).
2. Run this in your own PowerShell window, substituting your token locally. Do not commit or send the token in chat:

   ```powershell
   ngrok config add-authtoken YOUR_TOKEN
   ```

3. From the project root:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/share-ngrok.ps1
   ```

The helper checks the local app, starts/reuses an HTTPS tunnel on 5174 and adds its exact origin to the local shared gateway's CORS allowlist. It recreates only that gateway, retaining backend containers, databases, and the existing web preview. Temporary tunnel configuration and logs stay in ignored `.local/` files. Rerun the helper if your tunnel URL changes or if another command recreates the gateway with its original CORS configuration.

Share the printed HTTPS link with your testers. The endpoint is public while ngrok runs; use test accounts and data. Your laptop, Docker services and ngrok must remain running. Stop ngrok to stop sharing.

If startup reports `ERR_NGROK_121`, the installed ngrok version is too old for your account. Run `ngrok update`, then rerun the helper. Updating retains your account configuration. The helper reports this explicitly instead of only saying no tunnel was found. For other startup failures, inspect `.local/ngrok-error.log` locally; do not post account tokens.

Sign up/log in, group membership, text chat, voice notes and expenses can use this HTTP tunnel. LiveKit calls still need externally reachable signaling and media; forwarding only the web port does not provide that. Photo upload/download also needs its storage URLs to be reachable by the remote browser.
