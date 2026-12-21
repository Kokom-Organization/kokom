import assert from 'node:assert/strict';
import test from 'node:test';
import { startFakes, fixtures } from '../scripts/fakes.ts';
import { createAccess } from '../src/integrations/access.ts';

test('persisted public keys verify tokens after process restart with Identity offline', async () => {
  const values = new Map();
  const store = {
    async get(key) {
      return values.get(key) ?? null;
    },
    async set(key, value, ttl) {
      assert.equal(ttl, 3600);
      values.set(key, value);
    },
  };
  const fakes = await startFakes({ group: 0, identity: 0, jwks: 0 });
  const token = 'Bearer ' + (await fakes.token());
  const first = createAccess(fakes.env, store);
  try {
    await first.warmup();
    assert.ok(values.has('jwks:public'));
    assert.equal((await first.access.authenticate(token)).id, fixtures.alice);
  } finally {
    first.close();
    await fakes.close();
  }
  const cached = JSON.parse(values.get('jwks:public'));
  assert.ok(cached.cache.jwks.keys.length > 0);
  assert.ok(cached.cache.jwks.keys.every((key) => !('d' in key)));
  const restarted = createAccess(fakes.env, store);
  try {
    assert.equal((await restarted.access.authenticate(token)).id, fixtures.alice);
  } finally {
    restarted.close();
  }
  const differentSource = createAccess(
    {
      ...fakes.env,
      IDENTITY_JWKS_URL: fakes.env.IDENTITY_JWKS_URL + '?other-source',
    },
    store,
  );
  try {
    await assert.rejects(differentSource.access.authenticate(token), /Invalid/);
  } finally {
    differentSource.close();
  }
});

test('cache failure falls back to the configured Identity JWKS endpoint', async () => {
  const fakes = await startFakes({ group: 0, identity: 0, jwks: 0 });
  const integration = createAccess(fakes.env, {
    async get() {
      throw new Error('Cache offline');
    },
    async set() {
      throw new Error('Cache offline');
    },
  });
  try {
    assert.equal(
      (await integration.access.authenticate('Bearer ' + (await fakes.token()))).id,
      fixtures.alice,
    );
  } finally {
    integration.close();
    await fakes.close();
  }
});
