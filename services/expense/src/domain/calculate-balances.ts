import { splitByAmount } from "./split-by-amount.ts";
import type { ExpenseShare } from "./split-equally.ts";

export type BalanceExpense = {
  paidBy: string;
  totalCents: number;
  shares: readonly ExpenseShare[];
};

export type MemberBalance = {
  userId: string;
  balanceCents: number;
};

/**
 * Positive means the user should receive money. Negative means they owe money.
 * The caller supplies active expenses for a single group.
 */
export function calculateBalances(
  expenses: readonly BalanceExpense[],
): MemberBalance[] {
  const balances = new Map<string, bigint>();
  const add = (userId: string, cents: bigint) => {
    balances.set(userId, (balances.get(userId) ?? 0n) + cents);
  };

  for (const expense of expenses) {
    if (typeof expense.paidBy !== "string" || expense.paidBy.trim() === "") {
      throw new Error("Payer must be a nonempty user ID");
    }
    const shares = splitByAmount(expense.totalCents, expense.shares);
    add(expense.paidBy, BigInt(expense.totalCents));
    for (const { userId, shareCents } of shares) {
      add(userId, -BigInt(shareCents));
    }
  }

  return [...balances]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([userId, cents]) => {
      const balanceCents = Number(cents);
      if (!Number.isSafeInteger(balanceCents)) {
        throw new Error("Balance exceeds the supported safe integer range");
      }
      return { userId, balanceCents };
    });
}
