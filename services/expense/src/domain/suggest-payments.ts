import type { MemberBalance } from "./calculate-balances.ts";

export type SuggestedPayment = {
  fromUser: string;
  toUser: string;
  amountCents: number;
};

/**
 * Match debtors and creditors in user-ID order.
 * Clears balances with at most n - 1 payments, without promising the minimum.
 */
export function suggestPayments(
  balances: readonly MemberBalance[],
): SuggestedPayment[] {
  if (
    balances.some(({ userId, balanceCents }) =>
      typeof userId !== "string" || userId.trim() === "" ||
      !Number.isSafeInteger(balanceCents),
    ) ||
    new Set(balances.map(({ userId }) => userId)).size !== balances.length
  ) {
    throw new Error("Balances require unique user IDs and safe integer cents");
  }
  if (balances.reduce((sum, row) => sum + BigInt(row.balanceCents), 0n) !== 0n) {
    throw new Error("Balances must sum to zero");
  }

  const ordered = [...balances].sort((a, b) =>
    a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0,
  );
  const debtors = ordered.filter((row) => row.balanceCents < 0)
    .map((row) => ({ userId: row.userId, remaining: -row.balanceCents }));
  const creditors = ordered.filter((row) => row.balanceCents > 0)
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
