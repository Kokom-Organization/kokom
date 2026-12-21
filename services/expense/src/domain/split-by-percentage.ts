import type { ExpenseShare } from './split-equally.ts';

export type PercentageShare = {
  userId: string;
  percentage: number;
};

/**
 * Allocate cents using the largest remainder method.
 * Percentages have at most two decimal places. User ID breaks remainder ties.
 */
export function splitByPercentage(
  totalCents: number,
  participants: readonly PercentageShare[],
): ExpenseShare[] {
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw new Error('Total must be a positive safe integer in cents');
  }
  if (
    participants.length === 0 ||
    participants.some(({ userId }) => typeof userId !== 'string' || userId.trim() === '') ||
    new Set(participants.map(({ userId }) => userId)).size !== participants.length
  ) {
    throw new Error('Participants must contain unique, nonempty user IDs');
  }

  const rows = participants.map(({ userId, percentage }) => {
    // Parsing the decimal representation avoids rounding invalid precision away.
    if (
      !Number.isFinite(percentage) ||
      percentage < 0 ||
      percentage > 100 ||
      !/^\d+(\.\d{1,2})?$/.test(String(percentage))
    ) {
      throw new Error('Percentages must be between 0 and 100 with at most two decimals');
    }
    const [whole, fraction = ''] = String(percentage).split('.');
    const units = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    const product = BigInt(totalCents) * units;
    return {
      userId,
      units,
      shareCents: Number(product / 10000n),
      remainder: product % 10000n,
    };
  });

  if (rows.reduce((sum, row) => sum + row.units, 0n) !== 10000n) {
    throw new Error('Percentages must add up to 100');
  }

  rows.sort((a, b) =>
    a.remainder !== b.remainder
      ? a.remainder > b.remainder
        ? -1
        : 1
      : a.userId < b.userId
        ? -1
        : a.userId > b.userId
          ? 1
          : 0,
  );
  const leftover = totalCents - rows.reduce((sum, row) => sum + row.shareCents, 0);
  for (let index = 0; index < leftover; index++) {
    rows[index].shareCents++;
  }
  return rows
    .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0))
    .map(({ userId, shareCents }) => ({ userId, shareCents }));
}
