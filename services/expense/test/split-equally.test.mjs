import assert from 'node:assert/strict';
import test from 'node:test';
import { splitEqually } from '../src/domain/split-equally.ts';

test('splits an exact amount equally', () => {
  assert.deepEqual(splitEqually(120000, ['alice', 'bob', 'charlie']), [
    { userId: 'alice', shareCents: 40000 },
    { userId: 'bob', shareCents: 40000 },
    { userId: 'charlie', shareCents: 40000 },
  ]);
});

test('distributes leftover cents independently of input order', () => {
  const ids = ['charlie', 'alice', 'bob'];
  assert.deepEqual(splitEqually(10000, ids), [
    { userId: 'alice', shareCents: 3334 },
    { userId: 'bob', shareCents: 3333 },
    { userId: 'charlie', shareCents: 3333 },
  ]);
  assert.deepEqual(ids, ['charlie', 'alice', 'bob']);
});

test('allows zero shares when there are fewer cents than people', () => {
  assert.deepEqual(splitEqually(1, ['bob', 'alice']), [
    { userId: 'alice', shareCents: 1 },
    { userId: 'bob', shareCents: 0 },
  ]);
});

test('rejects invalid amounts and participants', () => {
  for (const total of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => splitEqually(total, ['alice']));
  }
  for (const ids of [[], [''], [' '], ['alice', 'alice']]) {
    assert.throws(() => splitEqually(100, ids));
  }
});

test('preserves totals across a range of amounts and group sizes', () => {
  for (let count = 1; count <= 20; count++) {
    const ids = Array.from({ length: count }, (_, index) => String(index));
    for (const total of [1, 2, 99, 100, 10000, Number.MAX_SAFE_INTEGER]) {
      const shares = splitEqually(total, ids);
      assert.equal(
        shares.reduce((sum, share) => sum + share.shareCents, 0),
        total,
      );
      assert.ok(shares.every((share) => Number.isSafeInteger(share.shareCents)));
      const values = shares.map((share) => share.shareCents);
      assert.ok(Math.max(...values) - Math.min(...values) <= 1);
    }
  }
});
