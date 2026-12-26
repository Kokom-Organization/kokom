import type { PageResult } from '../groups/types.ts';

export type Share = { userId: string; shareCents: number };
export type SplitInput =
  | { splitMode: 'EQUAL'; participantIds: string[] }
  | { splitMode: 'AMOUNT'; shares: Share[] }
  | { splitMode: 'PERCENTAGE'; participants: { userId: string; percentage: number }[] };
export type ExpenseInput = SplitInput & { description: string; paidBy: string; totalCents: number };
export type Expense = {
  id: string;
  groupId: string;
  description: string;
  paidBy: string;
  totalCents: number;
  splitMode: SplitInput['splitMode'];
  splits: Share[];
  createdAt: string;
  revisions?: { id: string; createdAt: string; snapshot: Expense }[];
};
export type SettlementInput = { toUser: string; amountCents: number };
export type Settlement = SettlementInput & {
  id: string;
  groupId: string;
  fromUser: string;
  createdAt: string;
};
export type Balance = { userId: string; balanceCents: number };
export type Payment = { fromUser: string; toUser: string; amountCents: number };
export interface ExpenseApi {
  list(groupId: string, cursor?: string): Promise<PageResult<Expense>>;
  get(id: string): Promise<Expense>;
  create(groupId: string, input: ExpenseInput): Promise<Expense>;
  update(id: string, input: ExpenseInput): Promise<Expense>;
  remove(id: string): Promise<void>;
  balances(groupId: string): Promise<PageResult<Balance>>;
  suggestions(groupId: string): Promise<PageResult<Payment>>;
  settlements(groupId: string, cursor?: string): Promise<PageResult<Settlement>>;
  settle(groupId: string, input: SettlementInput, idempotencyKey: string): Promise<Settlement>;
}
