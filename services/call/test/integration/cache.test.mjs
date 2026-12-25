import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Redis } from 'ioredis';
import { createRulesClient } from '@kokom/rules';
import { createLogger } from '@kokom/common';
import { createValkeyStore } from '../../src/cache/valkey.ts';
test('Valkey rules.updated invalidates Call rule snapshots without restarting', async (t) => {
  const url = process.env.VALKEY_TEST_URL;
  if (!url) {
    t.skip('Set VALKEY_TEST_URL to an isolated Valkey instance');
    return;
  }
  const cache = createValkeyStore(url, createLogger('call', 'silent'));
  let enabled = true;
  const rules = createRulesClient({
    cacheStore: cache.rulesCacheStore,
    fetchEffectiveRules: async () => ({ 'feature.calls': JSON.stringify(enabled) }),
  });
  const unsubscribe = cache.onRulesUpdated(() => rules.invalidate());
  const publisher = new Redis(url, { maxRetriesPerRequest: 1 });
  publisher.on('error', () => {});
  t.after(async () => {
    unsubscribe();
    await rules.close();
    await cache.close();
    publisher.disconnect();
  });
  await cache.connect();
  await cache.ready();
  const user = { id: 'call-cache-test', region: 'call-test', organization: 'isolated' };
  assert.equal(await rules.get(user, 'feature.calls'), true);
  enabled = false;
  await publisher.publish('rules.updated', JSON.stringify({ key: 'feature.calls' }));
  let actual = true;
  for (let attempt = 0; attempt < 40; attempt++) {
    actual = await rules.get(user, 'feature.calls');
    if (!actual) break;
    await delay(50);
  }
  assert.equal(actual, false);
});
