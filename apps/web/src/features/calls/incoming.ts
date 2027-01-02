import type { Notification } from '../groups/types.ts';
import type { Call } from './types.ts';
export const RING_WINDOW_MS = 30000;
export type IncomingCall = { notification: Notification; call: Call; groupName: string };
export function matchIncomingCall(
  notification: Notification,
  calls: Call[],
  now: number,
  userId: string,
  dismissed: string[],
) {
  const notified = Date.parse(notification.createdAt);
  if (
    notification.title !== 'Incoming call' ||
    notification.readAt ||
    !notification.groupId ||
    !Number.isFinite(notified) ||
    now < notified - 5000 ||
    now - notified >= RING_WINDOW_MS
  )
    return null;
  return (
    calls.find((call) => {
      const created = Date.parse(call.createdAt);
      return (
        call.groupId === notification.groupId &&
        ['RINGING', 'ACTIVE'].includes(call.status) &&
        Date.parse(call.expiresAt) > now &&
        now < created + RING_WINDOW_MS &&
        created <= notified + 1000 &&
        notified - created <= 30000 &&
        !dismissed.includes(call.id) &&
        !call.participants.some((p) => p.userId === userId && !p.leftAt)
      );
    }) ?? null
  );
}
