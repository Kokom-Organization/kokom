import type { ExpenseShare } from "./split-equally.ts";

/**
 * Validate exact shares supplied by the caller.
 * BigInt keeps the sum exact even when invalid inputs exceed the safe total.
 */
export function splitByAmount(
  totalCents: number,
  shares: readonly ExpenseShare[],
): ExpenseShare[] {
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw new Error("Total must be a positive safe integer in cents");
  }

  if (
    shares.length === 0 ||
    shares.some(
      ({ userId, shareCents }) =>
        typeof userId !== "string" ||
        userId.trim() === "" ||
        !Number.isSafeInteger(shareCents) ||
        shareCents < 0,
    ) ||
    new Set(shares.map(({ userId }) => userId)).size !== shares.length
  ) {
    throw new Error("Shares must have unique user IDs and nonnegative integer cents");
  }

  const sum = shares.reduce(
    (total, { shareCents }) => total + BigInt(shareCents),
    0n,
  );
  if (sum !== BigInt(totalCents)) {
    throw new Error("Shares must add up to the expense total");
  }

  return shares
    .map(({ userId, shareCents }) => ({ userId, shareCents }))
    .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}
