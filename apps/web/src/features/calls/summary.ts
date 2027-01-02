import type { Call } from './types.ts';

export function callAttendees(call: Call) {
  const people = new Map<
    string,
    {
      userId: string;
      name?: string | null;
      joinedAt: string;
      leftAt: string | null;
      present: boolean;
      sessions: number;
    }
  >();
  for (const session of call.participants) {
    if (!session.joinedAt || !Number.isFinite(Date.parse(session.joinedAt))) continue;
    const person = people.get(session.userId);
    const present = !call.endedAt && call.status !== 'ENDED' && !session.leftAt;
    const leftAt = session.leftAt ?? call.endedAt;
    if (!person)
      people.set(session.userId, {
        userId: session.userId,
        name: session.name,
        joinedAt: session.joinedAt,
        leftAt,
        present,
        sessions: 1,
      });
    else {
      person.sessions++;
      person.present ||= present;
      if (session.name?.trim()) person.name = session.name;
      if (Date.parse(session.joinedAt) < Date.parse(person.joinedAt))
        person.joinedAt = session.joinedAt;
      if (leftAt && (!person.leftAt || Date.parse(leftAt) > Date.parse(person.leftAt)))
        person.leftAt = leftAt;
    }
  }
  return [...people.values()].sort((a, b) => Date.parse(a.joinedAt) - Date.parse(b.joinedAt));
}

export function callSummary(call: Call, now = Date.now()) {
  const joined = new Set(
    call.participants.filter((person) => person.joinedAt).map((person) => person.userId),
  ).size;
  const start =
    call.status === 'RINGING' || ['NO_ANSWER', 'NOBODY_JOINED'].includes(call.endReason ?? '')
      ? NaN
      : call.answeredAt
        ? Date.parse(call.answeredAt)
        : call.startedAt
          ? Date.parse(call.startedAt)
          : NaN;
  const end = call.endedAt ? Date.parse(call.endedAt) : now;
  const ongoing = !call.endedAt && call.status !== 'ENDED' && Number.isFinite(start);
  const minutes =
    !['NO_ANSWER', 'NOBODY_JOINED'].includes(call.endReason ?? '') &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    (call.endedAt || ongoing)
      ? Math.max(0, (end - start) / 60000)
      : 0;
  const duration =
    minutes > 0 && minutes < 0.1
      ? '<0.1 min'
      : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(minutes)} min`;
  return {
    joined,
    started: Number.isFinite(start) ? new Date(start).toLocaleString() : 'Not started',
    duration,
    ongoing,
  };
}
