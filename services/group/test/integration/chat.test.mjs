import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createChatRepository } from '../../src/repositories/chat.repo.ts';
import { createGroupRepository } from '../../src/repositories/group.repo.ts';

test('chat database serializes identical sends, isolates cursors, and enforces membership and payload constraints', async (t) => {
  if (!process.env.DATABASE_URL) return t.skip('DATABASE_URL is not set');
  const db = new PrismaClient(),
    groups = createGroupRepository(db),
    repo = createChatRepository(db),
    senderId = randomUUID();
  const group = await groups.createGroupWithOwner({
    name: 'Chat integration',
    ownerId: senderId,
    joinedAt: new Date(),
  });
  t.after(async () => {
    await db.chatMessage.deleteMany({ where: { groupId: group.id } });
    await db.membership.deleteMany({ where: { groupId: group.id } });
    await db.group.delete({ where: { id: group.id } });
    await db.$disconnect();
  });
  const input = {
    groupId: group.id,
    senderId,
    senderName: 'Alice',
    clientMessageId: randomUUID(),
    kind: 'TEXT',
    text: 'Hello',
    fingerprint: 'hello',
  };
  const results = await Promise.all(Array.from({ length: 5 }, () => repo.create(input)));
  assert.equal(new Set(results.map((r) => r.record.id)).size, 1);
  assert.equal(results.filter((r) => !r.replay).length, 1);
  await assert.rejects(
    repo.create({ ...input, text: 'Changed', fingerprint: 'changed' }),
    (error) => error.code === 'CONFLICT',
  );
  await assert.rejects(
    repo.create({ ...input, senderId: randomUUID(), clientMessageId: randomUUID() }),
    (error) => error.code === 'FORBIDDEN',
  );
  await assert.rejects(
    repo.list(group.id, randomUUID(), 30),
    (error) => error.code === 'VALIDATION_FAILED',
  );
  await assert.rejects(
    db.chatMessage.create({ data: { ...input, clientMessageId: randomUUID(), text: null } }),
  );
  // Identical timestamps still page deterministically by message UUID.
  await db.chatMessage.createMany({
    data: Array.from({ length: 34 }, () => ({
      ...input,
      clientMessageId: randomUUID(),
      createdAt: new Date('2026-12-26T12:00:00.123Z'),
    })),
  });
  const first = await repo.list(group.id, undefined, 30);
  const second = await repo.list(group.id, first[29].id, 30);
  const ids = [...first.slice(0, 30), ...second].map((row) => row.id);
  assert.equal(ids.length, 35);
  assert.equal(new Set(ids).size, 35);
  await db.group.update({ where: { id: group.id }, data: { disbandedAt: new Date() } });
  await assert.rejects(
    repo.create({ ...input, clientMessageId: randomUUID() }),
    (error) => error.code === 'RULE_VIOLATION',
  );
  await db.membership.deleteMany({ where: { groupId: group.id } });
  await assert.rejects(repo.create(input), (error) => error.code === 'FORBIDDEN');
});
