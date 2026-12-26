import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateSplit } from '../src/domain/calculate-split.ts';
import { calculateBalances } from '../src/domain/calculate-balances.ts';
import { suggestPayments } from '../src/domain/suggest-payments.ts';

test('generated ledgers conserve every cent across split modes, permutations and repayments', () => {
  // A reproducible generator makes any failure repeatable without test dependencies.
  let state = 0x5eed1234;
  const random = (max) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % max;
  };
  for (let trial = 0; trial < 500; trial++) {
    const ids = Array.from({ length: 2 + random(7) }, (_, i) => `member-${i}`);
    const totalCents =
      trial % 25 === 0 ? Number.MAX_SAFE_INTEGER - random(1000) : 1 + random(1000000000);
    const cuts = [0, ...ids.slice(1).map(() => random(10001)), 10000].sort((a, b) => a - b);
    const percentages = ids.map((userId, i) => ({
      userId,
      percentage: (cuts[i + 1] - cuts[i]) / 100,
    }));
    for (const input of [
      { totalCents, splitMode: 'EQUAL', participantIds: ids },
      { totalCents, splitMode: 'PERCENTAGE', participants: percentages },
    ]) {
      const shares = calculateSplit(input);
      assert.equal(
        shares.reduce((n, s) => n + BigInt(s.shareCents), 0n),
        BigInt(totalCents),
      );
      assert.ok(shares.every((s) => Number.isSafeInteger(s.shareCents) && s.shareCents >= 0));
      assert.deepEqual(
        calculateSplit({ totalCents, splitMode: 'AMOUNT', shares: [...shares].reverse() }),
        [...shares].sort((a, b) => a.userId.localeCompare(b.userId)),
      );
      const permuted =
        input.splitMode === 'EQUAL'
          ? { ...input, participantIds: [...ids].reverse() }
          : { ...input, participants: [...percentages].reverse() };
      assert.deepEqual(calculateSplit(permuted), shares);
      const expenses = [{ totalCents, paidBy: ids[random(ids.length)], shares }];
      const balances = calculateBalances(expenses);
      assert.equal(
        balances.reduce((n, b) => n + BigInt(b.balanceCents), 0n),
        0n,
      );
      const settlements = suggestPayments(balances);
      assert.ok(settlements.every((s) => s.amountCents > 0 && Number.isSafeInteger(s.amountCents)));
      assert.ok(calculateBalances(expenses, settlements).every((b) => b.balanceCents === 0));
    }
  }
});
