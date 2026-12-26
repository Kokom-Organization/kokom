import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createCallRepository } from '../../src/repositories/call.repo.ts';

test('call history returns newest calls first regardless of UUID and preserves cursor paging', async (t) => {
  if (!process.env.DATABASE_URL) return t.skip('DATABASE_URL is not set');
  const db = new PrismaClient(),
    repo = createCallRepository(db),
    groupId = randomUUID();
  t.after(async () => {
    await db.call.deleteMany({ where: { groupId } });
    await db.$disconnect();
  });
  const common = {
    groupId,
    initiatorId: randomUUID(),
    videoEnabled: true,
    maxParticipants: 4,
    status: 'ENDED',
    endedAt: new Date(),
    expiresAt: new Date(Date.now() + 60000),
    roomDeletedAt: new Date(),
  };
  const older = 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    newer = '00000000-0000-4000-8000-000000000001';
  await db.call.createMany({
    data: [
      { ...common, id: older, roomName: `old-${groupId}`, createdAt: new Date(Date.now() - 20000) },
      { ...common, id: newer, roomName: `new-${groupId}`, createdAt: new Date(Date.now() - 10000) },
    ],
  });
  const page = await repo.list(groupId, { limit: 1 });
  assert.equal(page[0].id, newer);
  const next = await repo.list(groupId, { limit: 1, cursor: newer });
  assert.equal(next[0].id, older);
});
