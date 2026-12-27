import type { EventApi, RsvpSummary } from './types.ts';

export async function loadRsvpSummary(api: EventApi, eventId: string): Promise<RsvpSummary> {
  const items: RsvpSummary['items'] = [];
  let cursor: string | undefined;
  let summary: RsvpSummary;
  do {
    summary = await api.listRsvps(eventId, { limit: 100, cursor });
    items.push(...summary.items);
    cursor = summary.nextCursor || undefined;
  } while (cursor);
  return { ...summary, items, nextCursor: null };
}
