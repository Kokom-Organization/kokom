# Identity Signing Key Management (M4 Handoff — Spec Section 17.1 #8 & M1-DOC-01)

## Where the private key lives

- Path: `${KEY_DIR}/identity-private.pem` (default `./keys/identity-private.pem` relative to `services/identity/`).
- Format: RSA 2048-bit (or larger) PKCS#8 PEM, file mode `0400` or `0600`, directory mode `0500` (read-only mount) or `0700` (auto-generated dev).
- Container user: the Alpine image runs as non-root `node` (UID/GID `1000:1000`). The mounted key file must be readable by UID `1000`.
- **Never** commit it to Git, store it in PostgreSQL, store it in Valkey, or share it with another service.

## How it is created

- **Development (single replica):** if `${KEY_DIR}/identity-private.pem` does not exist, `createSigningKeyManager` creates `${KEY_DIR}` and generates the key pair atomically using a temporary file and hard link.
- **Production / multi-replica (pre-mounted read-only):** `createSigningKeyManager` reads `${KEY_DIR}/identity-private.pem` **before** attempting `mkdir`, so a read-only (`:ro`) secret mount works cleanly without write permissions.
- Only the **public key** (`kid` JWK thumbprint, `alg: "RS256"`) is stored in `identity.signing_keys` and published via:
  - `GET /.well-known/jwks.json` (HTTP `:4001`)
  - `kokom.identity.v1.IdentityService/GetPublicKeys` (gRPC `:5001`)

## Multi-replica deployment (shared read-only volume / secret mount)

Every `identity-service` replica **must** share the exact same `identity-private.pem` so all replicas sign with the same `kid`.

### 1. Pre-generate the production key once (off Git, on the VM or secrets vault)

```bash
mkdir -p /srv/kokom/secrets/identity
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 \
  -out /srv/kokom/secrets/identity/identity-private.pem
chown 1000:1000 /srv/kokom/secrets/identity/identity-private.pem
chmod 0400 /srv/kokom/secrets/identity/identity-private.pem
chmod 0500 /srv/kokom/secrets/identity
```

### 2. Mount read-only on every `identity` replica in Docker Compose

```yaml
services:
  identity:
    image: ghcr.io/<org>/kokom-identity:<git-sha>
    environment:
      KEY_DIR: /run/secrets/identity
      NODE_ENV: production
      GRPC_TLS_ENABLED: 'true'
      AUTH_ALLOW_TEST_KEY: 'false'
    volumes:
      - /srv/kokom/secrets/identity:/run/secrets/identity:ro
```

### 3. Alternative: AWS Secrets Manager / KMS (production on AWS)

- Store the PKCS#8 PEM as a single secret in **AWS Secrets Manager** (never in Floci in production).
- In the container entrypoint or deploy step, write it to `/run/secrets/identity/identity-private.pem` with mode `0400`, owner `1000:1000`, and set `KEY_DIR=/run/secrets/identity`.
- Grant `secretsmanager:GetSecretValue` only to the `identity-service` IAM role.

### 4. Verify multi-replica consistency

1. Confirm all `identity` replicas log the **same `kid`** on startup (`Identity started`).
2. Call `GET /.well-known/jwks.json` through the gateway — verify it returns public fields only (`kty`, `n`, `e`, `kid`, `alg`, `use`; **never** `d`, `p`, `q`).
3. Verify a token signed by replica 1 is accepted by replica 2 and by the other 5 services.

## What must be backed up

- Back up `/srv/kokom/secrets/identity/identity-private.pem` (or the Secrets Manager version) **encrypted at rest**, separately from PostgreSQL and Git.
- A corrupt, missing-on-ro, or <2048-bit `identity-private.pem` intentionally fails startup instead of silently rotating.

## How to rotate the key pair (zero downtime)

1. Confirm the current public key row exists in `identity.signing_keys` with `retired_at = NULL`.
2. Back up the old private key securely in case rollback is needed.
3. Generate a new 2048+ bit RSA PKCS#8 key into a temporary path, set owner `1000:1000` and mode `0400`, then atomically replace `/srv/kokom/secrets/identity/identity-private.pem` (`mv`).
4. Restart the `identity` replicas (rolling restart works cleanly). Identity publishes **both** the new public key and every non-retired row from `identity.signing_keys` in JWKS and `GetPublicKeys`.
5. Wait longer than `ACCESS_TOKEN_TTL` (default `15m`) so tokens signed by the old key expire naturally.
6. Set `retired_at = now()` on the old `identity.signing_keys` row and restart/reload so the old public key is removed from JWKS.

## Review note for M4

- Spec Section 12.2 lists `argon2` for password hashing; the current `identity-service` implementation uses Node's built-in salted, timing-safe `crypto.scrypt` so Alpine builds need no extra native toolchain.
- Floci is strictly local/dev/CI; do **not** run Floci in production.
