import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from 'redis';
import { createBalanceCache } from '../../src/integrations/cache.ts';
import { createAccess } from '../../src/integrations/access.ts';
import { startFakes, fixtures } from '../../scripts/fakes.ts';

test(
  'Valkey stores public keys with a one-hour TTL and serves them after restart',
  { skip: !process.env.VALKEY_TEST_URL },
  async (context) => {
    const url = process.env.VALKEY_TEST_URL;
    const inspector = createClient({ url });
    context.after(async () => {
      try {
        if (inspector.isReady) await inspector.del('jwks:public');
      } finally {
        if (inspector.isOpen) inspector.destroy();
      }
    });
    await inspector.connect();
    const fakes = await startFakes({ group: 0, identity: 0, jwks: 0 });
    let fakesClosed = false;
    async function closeFakes() {
      if (fakesClosed) return;
      fakesClosed = true;
      await fakes.close();
    }
    context.after(closeFakes);
    const token = 'Bearer ' + (await fakes.token());
    const cache = createBalanceCache(url);
    context.after(() => cache.close());
    const first = createAccess(fakes.env, cache.keyStore);
    try {
      await first.warmup();
      assert.equal((await first.access.authenticate(token)).id, fixtures.alice);
      const ttl = await inspector.ttl('jwks:public');
      assert.ok(ttl > 3500 && ttl <= 3600);
      const keys = JSON.parse(await inspector.get('jwks:public'));
      assert.ok(keys.cache.jwks.keys.every((key) => !('d' in key)));
      await closeFakes();
      const restarted = createAccess(fakes.env, cache.keyStore);
      try {
        await restarted.warmup();
        assert.equal((await restarted.access.authenticate(token)).id, fixtures.alice);
      } finally {
        restarted.close();
      }
    } finally {
      first.close();
    }
  },
);
