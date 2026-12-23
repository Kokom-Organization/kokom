# @kokom/auth-verify

Shared JWT verification middleware, JWKS Valkey cache, and gRPC token verifier for Kokom services.

## Exports

- `createAuthVerifier(options)` → `{ verifyToken, createGrpcTokenVerifier, requireAuth, requireRole, warmup }`
- `requireAuth(options?)`, `requireRole(role)`, `configureAuthVerifier(options)`
- `cachedJwks(url, store?)` (uses Valkey key `jwks:public`, 1-hour TTL, compatible with `services/expense/src/integrations/jwks.ts`)
- `createValkeyKeyStore(valkeyUrl)`
- Types: `Role`, `AuthenticatedUser`, `GrpcVerifiedActor`, `PublicKeyStore`, `AuthVerifyError`

## Usage with `@kokom/grpc` (M2)

```ts
import { createAuthVerifier } from '@kokom/auth-verify';
import { wrapUnaryHandler } from '@kokom/grpc';

const auth = createAuthVerifier({ jwksUrl: process.env.IDENTITY_JWKS_URL });
await auth.warmup();

const verifyToken = auth.createGrpcTokenVerifier();
const handler = wrapUnaryHandler(
  async (req, ctx) => {
    // ctx.actor = { id, role, region?, organization?, authorization }
  },
  { verifyToken },
);
```
