import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createOperations } from '../src/operations.ts';
import { createApp } from '../src/app.ts';
import { validateConfig } from '../src/config.ts';

test('readiness recovers from dependency failure and remains false during shutdown', async (t) => {
  let healthy = true;
  const operations = createOperations(
    {
      database: async () => {
        if (!healthy) throw new Error('Offline');
      },
    },
    'metrics-test-token',
  );
  const server = createApp(undefined, undefined, operations).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base + '/ready')).status, 200);
  healthy = false;
  assert.equal((await fetch(base + '/ready')).status, 503);
  assert.equal((await fetch(base + '/health')).status, 200);
  healthy = true;
  assert.equal((await fetch(base + '/ready')).status, 200);
  assert.equal((await fetch(base + '/metrics')).status, 401);
  const metrics = await fetch(base + '/metrics', {
    headers: { Authorization: 'Bearer metrics-test-token' },
  });
  assert.equal(metrics.status, 200);
  assert.match(await metrics.text(), /expense_ready 1/);
  operations.stop();
  assert.equal((await fetch(base + '/ready')).status, 503);
});

test('production configuration requires explicit TLS, service credentials and protected metrics', () => {
  assert.throws(() => validateConfig({ NODE_ENV: 'production' }), /required/);
  const config = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://production/db',
    VALKEY_URL: 'rediss://cache',
    IDENTITY_JWKS_URL: 'https://identity/.well-known/jwks.json',
    IDENTITY_GRPC_ADDR: 'identity:5001',
    GROUP_GRPC_ADDR: 'group:5003',
    GRPC_TLS_ENABLED: 'true',
    GRPC_CA_FILE: 'ca',
    GRPC_CERT_FILE: 'cert',
    GRPC_KEY_FILE: 'key',
    EXPENSE_SERVICE_PRIVATE_KEY_FILE: 'service-key',
    METRICS_TOKEN: 'a'.repeat(32),
  };
  assert.doesNotThrow(() => validateConfig(config));
  assert.throws(() => validateConfig({ ...config, AUTH_ALLOW_TEST_KEY: 'true' }), /test keys/);
  assert.throws(
    () => validateConfig({ ...config, IDENTITY_JWKS_URL: 'http://identity/keys' }),
    /HTTPS/,
  );
  assert.throws(() => validateConfig({ ...config, VALKEY_URL: 'redis://cache' }), /TLS/);
});
