# Shared development fixtures and fakes

Requires Node 24+. From the repository root:

```powershell
pnpm fakes
# In another terminal:
pnpm token alice
pnpm token admin
pnpm fixtures
```

The fake Identity and Group gRPC servers use ports 5001 and 5003. Their public
JWKS and development token endpoint use 4001. Do not run them on ports already
occupied by real services. Override `FAKE_IDENTITY_PORT`, `FAKE_GROUP_PORT` and
`FAKE_JWKS_PORT` as needed; the token command needs the same JWKS port.

The running fakes own an ephemeral signing key. The token command requests a
token from that instance, so its token always matches the advertised JWKS.
Restarting the fakes changes the key; request a new token afterward. Fixed user
IDs and rules are in `src/fixtures.ts`. The fake group contains Alice and Bob.
Tokens preserve each fixture user's role, including Admin.

Copy the environment addresses printed at startup into the consuming development
service and enable `AUTH_ALLOW_TEST_KEY=true` there. Fakes bind to loopback by
default and refuse to start in production. `FAKE_BIND_HOST` changes the development
bind address. Never configure production consumers to trust these keys.

`startFakes({ group: 0, identity: 0, jwks: 0 })` allocates independent ephemeral
ports for tests. Call the returned `close()` during teardown. The exported helpers
also include `TEST_USERS`, `TEST_GROUP_ID`, `fixtures`, `DEFAULT_TEST_RULES` and
`waitFor`. Fakes are deterministic fixtures, not a substitute for real-service
authorization, persistence or recovery acceptance tests.
