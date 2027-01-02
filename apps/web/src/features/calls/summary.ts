import type { Call } from './types.ts';

export function callSummary(call: Call, now = Date.now()) {
  const joined = new Set(
    call.participants.filter((person) => person.joinedAt).map((person) => person.userId),
  ).size;
  const start = call.startedAt ? Date.parse(call.startedAt) : NaN;
  const end = call.endedAt ? Date.parse(call.endedAt) : now;
  const ongoing = !call.endedAt && call.status !== 'ENDED' && Number.isFinite(start);
  const minutes =
    Number.isFinite(start) && Number.isFinite(end) && (call.endedAt || ongoing)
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
