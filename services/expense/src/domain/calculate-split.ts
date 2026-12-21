import { splitEqually } from './split-equally.ts';
import type { ExpenseShare } from './split-equally.ts';
import { splitByAmount } from './split-by-amount.ts';
import { splitByPercentage } from './split-by-percentage.ts';
import type { PercentageShare } from './split-by-percentage.ts';

// Internal domain input. The HTTP request contract will be defined separately.
export type SplitInput =
  | { splitMode: 'EQUAL'; totalCents: number; participantIds: readonly string[] }
  | { splitMode: 'AMOUNT'; totalCents: number; shares: readonly ExpenseShare[] }
  | { splitMode: 'PERCENTAGE'; totalCents: number; participants: readonly PercentageShare[] };

export function calculateSplit(input: SplitInput): ExpenseShare[] {
  switch (input.splitMode) {
    case 'EQUAL':
      return splitEqually(input.totalCents, input.participantIds);
    case 'AMOUNT':
      return splitByAmount(input.totalCents, input.shares);
    case 'PERCENTAGE':
      return splitByPercentage(input.totalCents, input.participants);
    default:
      throw new Error('Unsupported split mode');
  }
}
