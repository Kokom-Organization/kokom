# Identity Signing Key Management (M4 Handoff — Spec Section 17.1 #8)

## Where the private key lives

- Path: `${KEY_DIR}/identity-private.pem` (default `./keys/identity-private.pem` relative to `services/identity/`).
- Format: RSA 2048-bit (or larger) PKCS#8 PEM, file mode `0600`, directory mode `0700`.
- **Never** commit it to Git, store it in PostgreSQL, store it in Valkey, or share it with another service.

## How it is created

- On first startup, `createSigningKeyManager` generates the key pair atomically using a temporary file and hard link so two concurrent startups cannot overwrite each other.
- Only the **public key** (`kid` JWK thumbprint, `alg: "RS256"`) is stored in `identity.signing_keys` and published via:
  - `GET /.well-known/jwks.json` (HTTP `:4001`)
  - `kokom.identity.v1.IdentityService/GetPublicKeys` (gRPC `:5001`)

## What must be backed up

- Back up the Docker volume mounted at `${KEY_DIR}` (encrypted at rest, separate from the public repo).
- A corrupt or invalid `identity-private.pem` intentionally fails startup instead of silently rotating.

## How to rotate the key pair (zero downtime)

1. Ensure the current public key row exists in `identity.signing_keys` with `retired_at = NULL`.
2. Back up the old private key securely if rollback is needed.
3. Replace `${KEY_DIR}/identity-private.pem` with the newly generated 2048+ bit RSA key (or mount a fresh key file) and restart `identity-service`.
4. Identity publishes **both** the new public key and any non-retired rows from `identity.signing_keys` in JWKS and `GetPublicKeys`.
5. Wait longer than `ACCESS_TOKEN_TTL` (default `15m`) so all tokens signed by the old key expire naturally.
6. Set `retired_at = now()` on the old `identity.signing_keys` row and restart/reload so the old public key is removed from JWKS.
