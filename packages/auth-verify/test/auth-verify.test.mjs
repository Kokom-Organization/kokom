import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  AuthVerifyError,
  createAuthVerifier,
  JWKS_CACHE_KEY,
} from '../src/index.ts';

async function startJwksServer(jwk) {
  const server = createServer((req, res) => {
    if (req.url !== '/.well-known/jwks.json') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}/.well-known/jwks.json`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function createMemoryStore() {
  const map = new Map();
  return {
    map,
    async get(key) {
      return map.get(key) ?? null;
    },
    async set(key, value) {
      map.set(key, value);
    },
  };
}

function runMiddleware(middleware, req) {
  const res = { locals: {} };
  return new Promise((resolve) => {
    middleware(req, res, (err) => resolve({ err, req, res }));
  });
}

test('verifies RS256 tokens via cached JWKS and stores public keys under jwks:public', async (t) => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'key-1', alg: 'RS256', use: 'sig' };
  const jwks = await startJwksServer(jwk);
  t.after(() => jwks.close());

  const store = createMemoryStore();
  const verifier = createAuthVerifier({
    jwksUrl: jwks.url,
    keyStore: store,
    allowTestKey: false,
  });
  await verifier.warmup();

  const cached = JSON.parse(store.map.get(JWKS_CACHE_KEY));
  assert.equal(cached.url, jwks.url);
  assert.ok(cached.cache.jwks.keys.every((k) => !('d' in k)));

  const token = await new SignJWT({ role: 'ADMIN', region: 'IN', org: 'acme' })
    .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
    .setIssuer('kokom-identity')
    .setSubject('user-1')
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(privateKey);

  const authHeader = `Bearer ${token}`;
  const req = { get: (name) => (name.toLowerCase() === 'authorization' ? authHeader : undefined) };
  const authRes = await runMiddleware(verifier.requireAuth(), req);
  assert.equal(authRes.err, undefined);
  assert.deepEqual(req.user, {
    id: 'user-1',
    role: 'ADMIN',
    region: 'IN',
    organization: 'acme',
  });
  assert.equal(authRes.res.locals.userId, 'user-1');

  const adminOk = await runMiddleware(verifier.requireRole('ADMIN'), req);
  assert.equal(adminOk.err, undefined);

  const grpcActor = await verifier.createGrpcTokenVerifier()(authHeader);
  assert.deepEqual(grpcActor, {
    id: 'user-1',
    role: 'ADMIN',
    region: 'IN',
    organization: 'acme',
    authorization: authHeader,
  });
});

test('rejects missing tokens, role mismatches, and disabled test keys', async (t) => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const testJwk = {
    ...(await exportJWK(publicKey)),
    kid: 'expense-local-test-123',
    alg: 'RS256',
    use: 'sig',
  };
  const jwks = await startJwksServer(testJwk);
  t.after(() => jwks.close());

  const testToken = await new SignJWT({ role: 'USER', region: 'IN', org: 'test' })
    .setProtectedHeader({ alg: 'RS256', kid: testJwk.kid })
    .setIssuer('kokom-identity')
    .setSubject('alice')
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(privateKey);

  const strictVerifier = createAuthVerifier({ jwksUrl: jwks.url, allowTestKey: false });
  await assert.rejects(
    strictVerifier.verifyToken(`Bearer ${testToken}`),
    (err) => err instanceof AuthVerifyError && err.code === 'UNAUTHORIZED' && err.status === 401,
  );
  await assert.rejects(
    strictVerifier.verifyToken(undefined),
    (err) => err instanceof AuthVerifyError && err.code === 'UNAUTHORIZED',
  );

  const devVerifier = createAuthVerifier({ jwksUrl: jwks.url, allowTestKey: true });
  const user = await devVerifier.verifyToken(`Bearer ${testToken}`);
  assert.equal(user.id, 'alice');

  const missingUser = await runMiddleware(devVerifier.requireRole('ADMIN'), {});
  assert.equal(missingUser.err.code, 'UNAUTHORIZED');
  assert.equal(missingUser.err.status, 401);

  const wrongRole = await runMiddleware(devVerifier.requireRole('ADMIN'), { user });
  assert.equal(wrongRole.err.code, 'FORBIDDEN');
  assert.equal(wrongRole.err.status, 403);
});
