export type ExpenseShare = {
  userId: string;
  shareCents: number;
};

/**
 * Divide an integer amount without losing any cents.
 * Sorted user IDs receive leftover cents in order, so input order has no effect.
 */
export function splitEqually(
  totalCents: number,
  participantIds: readonly string[],
): ExpenseShare[] {
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw new Error('Total must be a positive safe integer in cents');
  }

  if (
    participantIds.length === 0 ||
    participantIds.some((id) => typeof id !== 'string' || id.trim() === '') ||
    new Set(participantIds).size !== participantIds.length
  ) {
    throw new Error('Participants must contain unique, nonempty user IDs');
  }

  const userIds = [...participantIds].sort();
  const baseShare = Math.floor(totalCents / userIds.length);
  const remainder = totalCents % userIds.length;

  return userIds.map((userId, index) => ({
    userId,
    shareCents: baseShare + (index < remainder ? 1 : 0),
  }));
}
