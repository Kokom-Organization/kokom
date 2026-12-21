import type { MemberBalance } from './calculate-balances.ts';

export type SuggestedPayment = {
  fromUser: string;
  toUser: string;
  amountCents: number;
};

/**
 * Find a minimum-payment partition for up to 20 nonzero balances.
 * Larger ledgers use a deterministic settlement plan to bound request cost.
 */
export function suggestPayments(balances: readonly MemberBalance[]): SuggestedPayment[] {
  if (
    balances.some(
      ({ userId, balanceCents }) =>
        typeof userId !== 'string' || userId.trim() === '' || !Number.isSafeInteger(balanceCents),
    ) ||
    new Set(balances.map(({ userId }) => userId)).size !== balances.length
  ) {
    throw new Error('Balances require unique user IDs and safe integer cents');
  }
  if (balances.reduce((sum, row) => sum + BigInt(row.balanceCents), 0n) !== 0n) {
    throw new Error('Balances must sum to zero');
  }

  const ordered = [...balances].sort((a, b) =>
    a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0,
  );
  const nonzero = ordered.filter((row) => row.balanceCents !== 0);
  if (nonzero.length > 0 && nonzero.length <= 20) {
    const count = nonzero.length;
    const size = 1 << count;
    // Twenty safe-integer balances fit in signed 64-bit subset sums.
    const sums = new BigInt64Array(size);
    const costs = new Uint8Array(size);
    const choices = new Uint8Array(size);
    costs.fill(count + 1);
    costs[0] = 0;
    for (let mask = 1; mask < size; mask++) {
      const lowest = mask & -mask;
      const index = 31 - Math.clz32(lowest);
      sums[mask] = sums[mask ^ lowest] + BigInt(nonzero[index].balanceCents);
      const extra = sums[mask] === 0n ? 0 : 1;
      for (let bits = mask; bits; bits &= bits - 1) {
        const bit = bits & -bits;
        const candidate = costs[mask ^ bit] + extra;
        if (candidate < costs[mask]) {
          costs[mask] = candidate;
          choices[mask] = 31 - Math.clz32(bit);
        }
      }
    }
    const sequence: MemberBalance[] = [];
    for (let mask = size - 1; mask; ) {
      const index = choices[mask];
      sequence.push(nonzero[index]);
      mask ^= 1 << index;
    }
    const result: SuggestedPayment[] = [];
    let group: MemberBalance[] = [];
    let sum = 0n;
    for (const row of sequence.reverse()) {
      group.push(row);
      sum += BigInt(row.balanceCents);
      if (sum === 0n) {
        result.push(...settle(group));
        group = [];
      }
    }
    return result;
  }
  return settle(nonzero);
}

function settle(ordered: readonly MemberBalance[]): SuggestedPayment[] {
  ordered = [...ordered].sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
  const debtors = ordered
    .filter((row) => row.balanceCents < 0)
    .map((row) => ({ userId: row.userId, remaining: -row.balanceCents }));
  const creditors = ordered
    .filter((row) => row.balanceCents > 0)
    .map((row) => ({ userId: row.userId, remaining: row.balanceCents }));

  const payments: SuggestedPayment[] = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const debtor = debtors[debtorIndex];
    const creditor = creditors[creditorIndex];
    const amountCents = Math.min(debtor.remaining, creditor.remaining);
    payments.push({ fromUser: debtor.userId, toUser: creditor.userId, amountCents });
    debtor.remaining -= amountCents;
    creditor.remaining -= amountCents;
    if (debtor.remaining === 0) debtorIndex++;
    if (creditor.remaining === 0) creditorIndex++;
  }
  return payments;
}
