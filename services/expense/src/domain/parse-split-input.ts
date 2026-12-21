import type { SplitInput } from './calculate-split.ts';
import { calculateSplit } from './calculate-split.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Convert untrusted data to our internal split input.
 * This is not yet the full HTTP expense-creation contract.
 */
export function parseSplitInput(value: unknown): SplitInput {
  if (!isRecord(value) || typeof value.totalCents !== 'number') {
    throw new Error('Split input must be an object with a numeric totalCents');
  }

  let input: SplitInput;
  switch (value.splitMode) {
    case 'EQUAL': {
      if (
        !Array.isArray(value.participantIds) ||
        !value.participantIds.every((id) => typeof id === 'string')
      ) {
        throw new Error('participantIds must be an array of strings');
      }
      input = {
        splitMode: 'EQUAL',
        totalCents: value.totalCents,
        participantIds: [...value.participantIds],
      };
      break;
    }
    case 'AMOUNT': {
      if (!Array.isArray(value.shares)) {
        throw new Error('shares must be an array');
      }
      const shares = value.shares.map((share: unknown) => {
        if (
          !isRecord(share) ||
          typeof share.userId !== 'string' ||
          typeof share.shareCents !== 'number'
        ) {
          throw new Error('Each share requires a userId and numeric shareCents');
        }
        return { userId: share.userId, shareCents: share.shareCents };
      });
      input = { splitMode: 'AMOUNT', totalCents: value.totalCents, shares };
      break;
    }
    case 'PERCENTAGE': {
      if (!Array.isArray(value.participants)) {
        throw new Error('participants must be an array');
      }
      const participants = value.participants.map((participant: unknown) => {
        if (
          !isRecord(participant) ||
          typeof participant.userId !== 'string' ||
          typeof participant.percentage !== 'number'
        ) {
          throw new Error('Each participant requires a userId and numeric percentage');
        }
        return { userId: participant.userId, percentage: participant.percentage };
      });
      input = { splitMode: 'PERCENTAGE', totalCents: value.totalCents, participants };
      break;
    }
    default:
      throw new Error('Unsupported split mode');
  }

  // Reuse existing business rules instead of duplicating money validation.
  calculateSplit(input);
  return input;
}
