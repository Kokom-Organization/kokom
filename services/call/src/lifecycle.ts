export const ANSWER_TIMEOUT_MS = 30000;
export const SOLO_GRACE_MS = 5000;
export type EndReason =
  | 'NO_ANSWER'
  | 'NOBODY_JOINED'
  | 'PARTICIPANTS_LEFT'
  | 'TIME_LIMIT'
  | 'ENDED_BY_USER';
type LifecycleCall = { status: string; createdAt: Date; expiresAt: Date; answeredAt?: Date | null };
type Session = { userId: string; joinedAt: Date; leftAt: Date | null };

export function callLifecycle(call: LifecycleCall, sessions: Session[], now: Date) {
  if (call.status === 'ENDED')
    return { answeredAt: call.answeredAt ?? null, reason: null as EndReason | null };
  const deadline = call.createdAt.getTime() + ANSWER_TIMEOUT_MS;
  const events = sessions
    .filter((session) => !session.leftAt || session.leftAt > session.joinedAt)
    .flatMap((session) => [
      { userId: session.userId, at: session.joinedAt.getTime(), delta: 1 },
      ...(session.leftAt
        ? [{ userId: session.userId, at: session.leftAt.getTime(), delta: -1 }]
        : []),
    ])
    .filter((event) => event.at <= now.getTime())
    .sort((a, b) => a.at - b.at || a.delta - b.delta);
  const counts = new Map<string, number>();
  let answeredAt = call.answeredAt?.getTime() ?? null;
  let aloneSince = answeredAt;
  for (const event of events) {
    const before = counts.size;
    const count = (counts.get(event.userId) ?? 0) + event.delta;
    if (count > 0) counts.set(event.userId, count);
    else counts.delete(event.userId);
    if (counts.size >= 2 && (answeredAt !== null || event.at <= deadline)) {
      answeredAt ??= event.at;
      aloneSince = null;
    } else if (answeredAt !== null && before >= 2 && counts.size < 2) aloneSince = event.at;
  }
  let reason: EndReason | null = null;
  if (call.expiresAt <= now) reason = 'TIME_LIMIT';
  else if (answeredAt === null && now.getTime() >= deadline)
    reason = sessions.length ? 'NO_ANSWER' : 'NOBODY_JOINED';
  else if (
    answeredAt !== null &&
    counts.size < 2 &&
    aloneSince !== null &&
    now.getTime() - aloneSince >= SOLO_GRACE_MS
  )
    reason = 'PARTICIPANTS_LEFT';
  return { answeredAt: answeredAt === null ? null : new Date(answeredAt), reason };
}
