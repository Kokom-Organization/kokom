import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createChatRepository } from '../../src/repositories/chat.repo.ts';
import { createGroupRepository } from '../../src/repositories/group.repo.ts';

test('shared media paginates past newer text and keeps database payload constraints', async (t) => {
  if (!process.env.DATABASE_URL) return t.skip('DATABASE_URL is not set');
  const db = new PrismaClient(),
    repo = createChatRepository(db),
    ownerId = randomUUID();
  const group = await createGroupRepository(db).createGroupWithOwner({
    name: 'Shared history integration',
    ownerId,
    joinedAt: new Date(),
  });
  t.after(async () => {
    await db.chatMessage.deleteMany({ where: { groupId: group.id } });
    await db.membership.deleteMany({ where: { groupId: group.id } });
    await db.group.delete({ where: { id: group.id } });
    await db.$disconnect();
  });
  const base = {
    groupId: group.id,
    senderId: ownerId,
    senderName: 'Test member',
    fingerprint: 'history-test',
  };
  await db.chatMessage.createMany({
    data: Array.from({ length: 35 }, () => ({
      ...base,
      clientMessageId: randomUUID(),
      kind: 'PHOTO',
      sharedData: { id: randomUUID(), title: 'Photo' },
      createdAt: new Date('2026-12-20T12:00:00.123Z'),
    })),
  });
  await db.chatMessage.createMany({
    data: Array.from({ length: 40 }, () => ({
      ...base,
      clientMessageId: randomUUID(),
      kind: 'TEXT',
      text: 'Newer message',
    })),
  });
  const latest = await repo.list(group.id, undefined, 30);
  assert.ok(latest.every((row) => row.kind === 'TEXT'));
  const ids = [];
  let before;
  for (;;) {
    const rows = await repo.list(group.id, before, 10, 'PHOTO');
    ids.push(...rows.slice(0, 10).map((row) => row.id));
    assert.ok(
      rows.every(
        (row) =>
          row.kind === 'PHOTO' && row.sharedData.title === 'Photo' && row.voiceData === undefined,
      ),
    );
    if (rows.length <= 10) break;
    before = rows[9].id;
  }
  assert.equal(ids.length, 35);
  assert.equal(new Set(ids).size, 35);
  await assert.rejects(
    repo.list(group.id, latest[0].id, 10, 'PHOTO'),
    (error) => error.code === 'VALIDATION_FAILED',
  );
  await assert.rejects(
    db.chatMessage.create({ data: { ...base, clientMessageId: randomUUID(), kind: 'PHOTO' } }),
  );
  await assert.rejects(
    db.chatMessage.create({
      data: {
        ...base,
        clientMessageId: randomUUID(),
        kind: 'PHOTO',
        text: 'Wrong payload',
        sharedData: { id: randomUUID(), title: 'Photo' },
      },
    }),
  );
});
