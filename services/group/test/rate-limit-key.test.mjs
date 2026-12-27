import assert from 'node:assert/strict';
import test from 'node:test';
import { createRateLimitKey } from '../src/adapters/rate-limit-key.ts';

test('verified accounts behind one proxy have independent quotas and forged tokens cannot choose one', async () => {
  const key = createRateLimitKey({
    async verifyToken(token) {
      if (token === 'Bearer alice') return { id: 'alice' };
      if (token === 'Bearer bob') return { id: 'bob' };
      throw new Error('Invalid signature');
    },
  });
  const request = (token) => ({ ip: '172.21.0.2', get: () => token });
  assert.equal(await key(request('Bearer alice')), 'user:alice');
  assert.equal(await key(request('Bearer bob')), 'user:bob');
  assert.equal(await key(request('Bearer forged-alice')), 'ip:172.21.0.2');
  assert.equal(await key(request(undefined)), 'ip:172.21.0.2');
});
