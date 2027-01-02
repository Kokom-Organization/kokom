import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '#prisma';
import { createSecureService } from '../src/services/secure.service.ts';
import { createChatRepository } from '../src/repositories/chat.repo.ts';
import {
  generateIdentity,
  seal,
  reveal,
  openAttachment,
} from '../../../apps/web/src/features/secure/crypto.ts';
const url = process.env.SECURE_TEST_DATABASE_URL;

test(
  'encrypted group and private messaging persist ciphertext, enforce membership, retry safely, deliver receipts, and recover keys',
  { skip: !url },
  async () => {
    const db = new PrismaClient({ datasourceUrl: url });
    await db.$connect();
    const alice = randomUUID(),
      bob = randomUUID(),
      outsider = randomUUID(),
      group = randomUUID();
    const profiles = new Map([
      [alice, { id: alice, name: 'Alice', status: 'ACTIVE' }],
      [bob, { id: bob, name: 'Bob', status: 'ACTIVE' }],
      [outsider, { id: outsider, name: 'Outsider', status: 'ACTIVE' }],
    ]);
    const service = createSecureService({
      db,
      identity: {
        async getUser(id) {
          return profiles.get(id);
        },
        async getUsers(ids) {
          return ids.map((id) => profiles.get(id));
        },
      },
    });
    try {
      await db.$executeRawUnsafe(
        'INSERT INTO groups(id,name,owner_id) VALUES($1::uuid,$2,$3)',
        group,
        'Secure circle',
        alice,
      );
      for (const uid of [alice, bob])
        await db.$executeRawUnsafe(
          'INSERT INTO memberships(group_id,user_id,role,joined_at) VALUES($1::uuid,$2,$3,now())',
          group,
          uid,
          uid === alice ? 'OWNER' : 'MEMBER',
        );
      const [a, b, o] = await Promise.all([
        generateIdentity(alice),
        generateIdentity(bob),
        generateIdentity(outsider),
      ]);
      for (const [uid, key] of [
        [alice, a],
        [bob, b],
        [outsider, o],
      ])
        await service.enroll(uid, 'Bearer test', {
          publicKey: key.publicKey,
          protectedKey: key.protectedKey,
        });
      await assert.rejects(
        service.enroll(alice, 'Bearer test', {
          publicKey: b.publicKey,
          protectedKey: b.protectedKey,
        }),
        /belonging/,
      );
      assert.deepEqual(await service.contacts(alice, 'Bearer test'), [
        { userId: bob, name: 'Bob' },
      ]);
      await assert.rejects(
        service.startDirect(alice, outsider, 'Bearer test'),
        /members of your groups/,
      );
      const direct = await service.startDirect(alice, bob, 'Bearer test');
      assert.equal((await service.startDirect(bob, alice, 'Bearer test')).id, direct.id);
      await assert.rejects(service.audience(direct.id, outsider, 'Bearer test'), /not available/);
      const audience = await service.audience(group, alice, 'Bearer test');
      assert.equal(audience.length, 2);
      const clientId = randomUUID(),
        text = 'Private weekend plan: meet at 4';
      const draft = await seal(group, alice, clientId, text, audience, a.key);
      const [sent, retry] = await Promise.all([
        service.send(group, alice, 'Bearer test', draft),
        service.send(group, alice, 'Bearer test', draft),
      ]);
      assert.equal(sent.message.id, retry.message.id);
      assert.equal([sent, retry].filter((r) => r.replay).length, 1);
      const rows = await db.$queryRawUnsafe(
        'SELECT envelope::text AS payload FROM secure_messages WHERE id=$1::uuid',
        sent.message.id,
      );
      assert.equal(rows[0].payload.includes(text), false);
      const preview = await createChatRepository(db).previews(alice, [group]);
      assert.equal(preview[0].message.kind, 'ENCRYPTED');
      assert.equal(preview[0].message.text, null);
      assert.equal(preview[0].message.envelope, undefined);
      const page = await service.history(group, bob);
      const plain = await reveal(
        page.items[0],
        b.key,
        audience.find((p) => p.userId === alice),
      );
      assert.equal(plain.text, text);
      await service.read(group, bob, [sent.message.id]);
      const read = await service.history(group, alice);
      assert.equal(read.items[0].delivered, 1);
      assert.equal(read.items[0].seen, 1);
      const changed = await seal(group, alice, clientId, 'Changed retry', audience, a.key);
      await assert.rejects(
        service.send(group, alice, 'Bearer test', changed),
        /retry details changed/,
      );
      const file = new File(
        [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])],
        'moment.png',
        { type: 'image/png' },
      );
      const media = await seal(group, alice, randomUUID(), 'A moment', audience, a.key, file);
      const uploaded = await service.send(group, alice, 'Bearer test', media);
      const manifest = await reveal(
        uploaded.message,
        b.key,
        audience.find((p) => p.userId === alice),
      );
      const binary = await service.attachment(group, uploaded.message.id, bob);
      const opened = await openAttachment(
        binary,
        manifest.file,
        b.key,
        audience.find((p) => p.userId === alice),
      );
      assert.deepEqual(
        new Uint8Array(await opened.arrayBuffer()),
        new Uint8Array(await file.arrayBuffer()),
      );
      const altered = new Uint8Array(binary);
      altered[0] ^= 1;
      await assert.rejects(
        openAttachment(
          altered,
          manifest.file,
          b.key,
          audience.find((p) => p.userId === alice),
        ),
        /does not match/,
      );
      await assert.rejects(service.remove(group, sent.message.id, bob, true), /Only the sender/);
      await service.remove(group, sent.message.id, bob, false);
      assert.equal(
        (await service.history(group, bob)).items.some((m) => m.id === sent.message.id),
        false,
      );
      assert.equal(
        (await service.history(group, alice)).items.some((m) => m.id === sent.message.id),
        true,
      );
      await service.remove(group, uploaded.message.id, alice, true);
      const removed = await db.$queryRawUnsafe(
        'SELECT envelope,attachment,deleted_at FROM secure_messages WHERE id=$1::uuid',
        uploaded.message.id,
      );
      assert.equal(removed[0].envelope, null);
      assert.equal(removed[0].attachment, null);
      assert.ok(removed[0].deleted_at);
      const directAudience = await service.audience(direct.id, alice, 'Bearer test');
      const ticket = await service.ticket(alice);
      assert.equal(await service.ticketUser(ticket.token), alice);
      profiles.get(alice).status = 'SUSPENDED';
      await assert.rejects(service.ticketUser(ticket.token), /active account/);
      profiles.get(alice).status = 'ACTIVE';
      const parentExpiry = Math.floor(Date.now() / 1000) + 30;
      const parentToken = `Bearer header.${Buffer.from(JSON.stringify({ exp: parentExpiry })).toString('base64url')}.signature`;
      const bounded = await service.ticket(alice, parentToken);
      assert.equal(Date.parse(bounded.expiresAt), parentExpiry * 1000);
      await service.send(
        direct.id,
        alice,
        '',
        await seal(direct.id, alice, randomUUID(), 'Background ciphertext', directAudience, a.key),
        true,
      );
      await service.revoke(alice);
      await assert.rejects(service.ticketUser(ticket.token), /expired/);
      await db.$executeRawUnsafe(
        'DELETE FROM memberships WHERE group_id=$1::uuid AND user_id=$2',
        group,
        bob,
      );
      await assert.rejects(service.history(group, bob), /membership/);
      await assert.rejects(service.attachment(group, uploaded.message.id, bob), /membership/);
      await assert.rejects(
        service.send(
          group,
          alice,
          'Bearer test',
          await seal(group, alice, randomUUID(), 'Changed group', audience, a.key),
        ),
        /members or keys changed/,
      );
      assert.equal((await service.history(direct.id, bob)).items.length, 1);
    } finally {
      await db.$disconnect();
    }
  },
);
