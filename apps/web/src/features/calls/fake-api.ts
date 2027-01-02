import type { GroupApi } from '../groups/types.ts';
import type { Call, CallApi } from './types.ts';
export function createFakeCallApi(groups: GroupApi): CallApi {
  const calls = new Map<string, Call>();
  return {
    preview: true,
    async get(id) {
      const row = calls.get(id);
      if (!row) throw new Error('Call not found');
      await groups.getGroup(row.groupId);
      if (
        row.status !== 'ENDED' &&
        Date.now() >= Date.parse(row.createdAt) + 30000 &&
        !row.answeredAt
      ) {
        row.status = 'ENDED';
        row.endedAt = new Date().toISOString();
        row.endReason = row.participants.length ? 'NO_ANSWER' : 'NOBODY_JOINED';
      }
      return structuredClone(row);
    },
    async start(groupId, video, eventId) {
      await groups.getGroup(groupId);
      let row = [...calls.values()].find((c) => c.groupId === groupId && c.status !== 'ENDED');
      if (!row) {
        const id = crypto.randomUUID();
        row = {
          id,
          groupId,
          initiatorId: groups.getCurrentUser().id,
          eventId,
          roomName: `preview-${id}`,
          videoEnabled: video,
          status: 'RINGING',
          createdAt: new Date().toISOString(),
          startedAt: null,
          endedAt: null,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
          participants: [],
        };
        calls.set(id, row);
      }
      return {
        callId: row.id,
        roomName: row.roomName,
        status: row.status,
        videoEnabled: row.videoEnabled,
      };
    },
    async token() {
      throw new Error('Live audio/video requires real API mode and a running LiveKit server.');
    },
    async leave(id) {
      if (!calls.has(id)) throw new Error('Call not found');
    },
    async end(id) {
      const row = calls.get(id);
      if (!row) throw new Error('Call not found');
      await groups.getGroup(row.groupId);
      row.status = 'ENDED';
      row.endedAt = new Date().toISOString();
    },
    async history(groupId, cursor) {
      await groups.getGroup(groupId);
      const rows = [...calls.values()].filter((c) => c.groupId === groupId).reverse();
      const start = cursor ? rows.findIndex((c) => c.id === cursor) + 1 : 0;
      return {
        items: structuredClone(rows.slice(start, start + 50)).map((call) => ({
          ...call,
          participants: call.participants.map((person) => ({
            ...person,
            name: groups.getUserName(person.userId),
          })),
        })),
        nextCursor: rows.length > start + 50 ? rows[start + 49].id : null,
      };
    },
  };
}
