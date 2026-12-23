import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createGrpcClient, GrpcClientError } from '@kokom/grpc';
import { AppError } from '../src/adapters/common.ts';
import { createGroupService } from '../src/services/group.service.ts';
import { createNotificationService } from '../src/services/notification.service.ts';
import { buildGroupGrpcServer } from '../src/grpc/server.ts';
import { createTestCache, createTestMailer, createTestStores } from './helpers/in-memory-repos.ts';

const ALICE = '00000000-0000-4000-8000-000000000001';
const BOB = '00000000-0000-4000-8000-000000000002';
const STRANGER = '00000000-0000-4000-8000-000000000009';
const protoPath = fileURLToPath(new URL('../../../proto/group/v1/group.proto', import.meta.url));

test('GroupService gRPC server handles IsMember, ListMembers, NotifyMembers, and auth errors', async (context) => {
  const stores = createTestStores();
  const cache = createTestCache();
  const mailer = createTestMailer();
  const rules = {
    async get() {
      return 20;
    },
  };
  const groupService = createGroupService({ groupRepo: stores.groupRepo, cache, rules });
  const notificationService = createNotificationService({
    notificationRepo: stores.notificationRepo,
    groupRepo: stores.groupRepo,
    identityClient: {
      async getUsers() {
        return [
          {
            id: BOB,
            name: 'Bob',
            email: 'bob@x.com',
            phone: '',
            dateOfBirth: '1998-01-01',
            region: 'IN',
            organization: 'kokom',
            role: 'USER',
            status: 'ACTIVE',
          },
        ];
      },
    },
    mailer,
  });

  const group = await stores.groupRepo.createGroupWithOwner({
    name: 'Core',
    ownerId: ALICE,
    joinedAt: new Date(),
  });
  await stores.groupRepo.acceptInviteAtomic({
    token: (
      await stores.inviteRepo.createInvite({
        groupId: group.id,
        token: 'seed-invite',
        createdBy: ALICE,
        expiresAt: new Date(Date.now() + 60_000),
        maxUses: 5,
      })
    ).token,
    userId: BOB,
    maxSize: 20,
    now: new Date(),
  });

  const users = {
    alice: {
      id: ALICE,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
      authorization: 'Bearer alice',
    },
    stranger: {
      id: STRANGER,
      role: 'USER',
      region: 'IN',
      organization: 'kokom',
      authorization: 'Bearer stranger',
    },
  };
  const auth = {
    createGrpcTokenVerifier() {
      return async (authorization) => {
        const user = users[authorization?.replace(/^Bearer /, '') ?? ''];
        if (!user) throw new AppError('UNAUTHORIZED', 'Invalid token');
        return user;
      };
    },
  };

  const server = buildGroupGrpcServer({
    serviceName: 'group',
    groupService,
    notificationService,
    auth,
  });
  const port = await server.listen(0, '127.0.0.1');
  const client = createGrpcClient({
    address: `127.0.0.1:${port}`,
    protoPath,
    packageName: 'kokom.group.v1',
    serviceName: 'GroupService',
  });
  context.after(async () => {
    client.close();
    await server.close();
  });

  // IsMember (matches M3 expense-service call shape)
  const memberYes = await client.call(
    'isMember',
    { groupId: group.id, userId: ALICE },
    { authorization: 'Bearer alice' },
  );
  assert.deepEqual(memberYes, { isMember: true, role: 'OWNER' });

  const memberNo = await client.call(
    'isMember',
    { groupId: group.id, userId: STRANGER },
    { authorization: 'Bearer alice' },
  );
  assert.deepEqual(memberNo, { isMember: false, role: '' });

  // ListMembers succeeds for member, fails for stranger
  const listed = await client.call(
    'listMembers',
    { groupId: group.id },
    { authorization: 'Bearer alice' },
  );
  assert.equal(listed.members.length, 2);

  await assert.rejects(
    client.call('listMembers', { groupId: group.id }, { authorization: 'Bearer stranger' }),
    (error) => error instanceof GrpcClientError && error.code === 'FORBIDDEN',
  );

  // NotifyMembers excludes sender, stores in-app notification, sends email (matches M3 expense-service)
  const notifyRes = await client.call(
    'notifyMembers',
    {
      groupId: group.id,
      title: 'Expense update',
      body: 'Alice added Dinner',
      excludeUserIds: [ALICE],
    },
    { authorization: 'Bearer alice' },
  );
  assert.deepEqual(notifyRes, { notified: 1 });
  assert.equal(stores.notifications.size, 1);
  assert.equal(
    mailer.sent.some((m) => m.type === 'notification' && m.to === 'bob@x.com'),
    true,
  );

  // Missing bearer token -> UNAUTHENTICATED
  await assert.rejects(
    client.call('isMember', { groupId: group.id, userId: ALICE }),
    (error) => error instanceof GrpcClientError && error.code === 'UNAUTHORIZED',
  );
});
