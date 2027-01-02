import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '#prisma';
import { createChatRepository } from '../src/repositories/chat.repo.ts';
import { createChatService } from '../src/services/chat.service.ts';

test(
  'real chat receipts preserve recipient snapshots, enforce membership and never regress after concurrent acknowledgements',
  { skip: !process.env.CHAT_TEST_DATABASE_URL },
  async () => {
    const db = new PrismaClient({ datasourceUrl: process.env.CHAT_TEST_DATABASE_URL });
    const group = randomUUID(),
      other = randomUUID(),
      alice = randomUUID(),
      bob = randomUUID(),
      carol = randomUUID(),
      outsider = randomUUID();
    const user = (id) => ({ id, role: 'USER' });
    const service = createChatService({
      repo: createChatRepository(db),
      identity: {
        async getUser(id) {
          return { id, name: id, status: 'ACTIVE' };
        },
      },
      groups: {
        findGroupById: (id) => db.group.findUnique({ where: { id } }),
        findMembership: (groupId, userId) =>
          db.membership.findUnique({ where: { groupId_userId: { groupId, userId } } }),
      },
    });
    try {
      for (const id of [group, other]) {
        await db.$executeRawUnsafe(
          'INSERT INTO groups(id,name,owner_id) VALUES($1::uuid,$2,$3)',
          id,
          'Receipt validation',
          alice,
        );
        for (const uid of [alice, bob, carol])
          await db.$executeRawUnsafe(
            'INSERT INTO memberships(group_id,user_id,role,joined_at) VALUES($1::uuid,$2,$3,now())',
            id,
            uid,
            uid === alice ? 'OWNER' : 'MEMBER',
          );
      }
      const first = (
        await service.text(group, user(alice), 'fixture', {
          clientMessageId: randomUUID(),
          text: 'Receipt test',
        })
      ).message;
      const counts = async () => {
        const message = (await service.list(group, user(alice))).items.find(
          (m) => m.id === first.id,
        );
        return [message.recipients, message.delivered, message.seen];
      };
      assert.deepEqual(await counts(), [2, 0, 0]);
      await service.acknowledge(group, user(alice), [first.id], true);
      assert.deepEqual(await counts(), [2, 0, 0]);
      await assert.rejects(service.acknowledge(group, user(outsider), [first.id], true), {
        code: 'FORBIDDEN',
      });
      await service.acknowledge(group, user(bob), [first.id], false);
      assert.deepEqual(await counts(), [2, 1, 0]);
      await service.acknowledge(group, user(carol), [first.id], false);
      assert.deepEqual(await counts(), [2, 2, 0]);
      await service.acknowledge(group, user(bob), [first.id], true);
      assert.deepEqual(await counts(), [2, 2, 1]);
      await Promise.all([
        service.acknowledge(group, user(carol), [first.id], true),
        service.acknowledge(group, user(bob), [first.id], false),
      ]);
      assert.deepEqual(await counts(), [2, 2, 2]);
      const foreign = (
        await service.text(other, user(alice), 'fixture', {
          clientMessageId: randomUUID(),
          text: 'Other room',
        })
      ).message;
      await service.acknowledge(group, user(bob), [foreign.id], true);
      const unread = (await service.list(other, user(alice))).items[0];
      assert.deepEqual([unread.delivered, unread.seen], [0, 0]);
      await db.membership.delete({ where: { groupId_userId: { groupId: group, userId: bob } } });
      await assert.rejects(service.acknowledge(group, user(bob), [first.id], true), {
        code: 'FORBIDDEN',
      });
      assert.deepEqual(await counts(), [2, 2, 2]);
      const next = (
        await service.text(group, user(alice), 'fixture', {
          clientMessageId: randomUUID(),
          text: 'New membership snapshot',
        })
      ).message;
      assert.equal(next.recipients, 1);
    } finally {
      await db.chatMessage.deleteMany({ where: { groupId: { in: [group, other] } } });
      await db.membership.deleteMany({ where: { groupId: { in: [group, other] } } });
      await db.group.deleteMany({ where: { id: { in: [group, other] } } });
      await db.$disconnect();
    }
  },
);
