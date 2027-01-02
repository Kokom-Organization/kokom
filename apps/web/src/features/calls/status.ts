import type { Call } from './types.ts';
export function callEndMessage(reason: Call['endReason']) {
  return reason === 'NO_ANSWER'
    ? 'No answer. Call ended.'
    : reason === 'NOBODY_JOINED'
      ? 'Nobody joined. Call disconnected.'
      : reason === 'PARTICIPANTS_LEFT'
        ? 'Everyone left. Call disconnected.'
        : reason === 'TIME_LIMIT'
          ? 'Time limit reached. Call ended.'
          : 'Call ended.';
}
