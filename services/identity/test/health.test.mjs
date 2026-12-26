import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { credentials, makeGenericClientConstructor } from '@grpc/grpc-js';
import { service } from 'grpc-health-check';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { startGrpcServer } from '../src/grpc/server.ts';

test('defaults to the assigned ports and rejects unsafe production or TLS configs', () => {
  const database = { DATABASE_URL: 'postgresql://identity:test@db:5432/kokom?schema=identity' };
  const config = loadConfig(database);
  assert.equal(config.HTTP_PORT, 4001);
  assert.equal(config.GRPC_PORT, 5001);
  assert.equal(config.ACCESS_TOKEN_TTL, '15m');
  assert.equal(config.REFRESH_TOKEN_TTL_DAYS, 7);
  assert.throws(() => loadConfig({ HTTP_PORT: '70000' }), /HTTP_PORT/);
  assert.throws(() => loadConfig({}), /DATABASE_URL/);
  assert.throws(() => loadConfig({ DATABASE_URL: '' }), /DATABASE_URL/);
  assert.throws(() => loadConfig({ DATABASE_URL: '  ' }), /DATABASE_URL/);
  assert.throws(() => loadConfig({ ...database, NODE_ENV: 'production' }), /production requires/);
  assert.throws(
    () => loadConfig({ ...database, GRPC_TLS_ENABLED: 'true' }),
    /GRPC_KEY_FILE, GRPC_CERT_FILE/,
  );
  // Empty optional values loaded from .env should be treated as unset when TLS is off.
  const fromDotEnv = loadConfig({
    GRPC_TLS_ENABLED: 'false',
    GRPC_KEY_FILE: '',
    GRPC_CERT_FILE: '',
    ...database,
  });
  assert.equal(fromDotEnv.GRPC_KEY_FILE, undefined);
  assert.equal(fromDotEnv.GRPC_CERT_FILE, undefined);
  assert.equal(fromDotEnv.DATABASE_URL, database.DATABASE_URL);
  const prod = loadConfig({
    NODE_ENV: 'production',
    GRPC_TLS_ENABLED: 'true',
    GRPC_KEY_FILE: '/certs/key.pem',
    GRPC_CERT_FILE: '/certs/cert.pem',
    AUTH_ALLOW_TEST_KEY: 'false',
    DATABASE_URL: 'postgresql://identity:secret@db:5432/kokom?schema=identity',
  });
  assert.equal(prod.NODE_ENV, 'production');
  assert.equal(prod.GRPC_TLS_ENABLED, true);
});

test('HTTP reports health and returns the project error envelope for a missing route', async (t) => {
  const server = createApp({ keys: [] }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok', service: 'identity' });

  const missing = await fetch(`${base}/missing`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), {
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found',
      requestId: missing.headers.get('X-Request-Id'),
    },
  });
  assert.ok(missing.headers.get('X-Request-Id'));
});

test('standard gRPC health switches to SERVING when both listeners are ready', async (t) => {
  const server = await startGrpcServer(0, []);
  t.after(() => server.close());
  const HealthClient = makeGenericClientConstructor(service, 'Health');
  const client = new HealthClient(`127.0.0.1:${server.port}`, credentials.createInsecure());
  t.after(() => client.close());
  const check = (name) =>
    new Promise((resolve, reject) => {
      client.check({ service: name }, { deadline: Date.now() + 2000 }, (error, result) => {
        if (error) reject(error);
        else resolve(result.status);
      });
    });
  assert.equal(await check(''), 'NOT_SERVING');
  server.ready();
  assert.equal(await check(''), 'SERVING');
  assert.equal(await check('identity'), 'SERVING');
});
