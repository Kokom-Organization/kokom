import { createHash, randomBytes } from 'node:crypto';
import type { PrismaClient, Prisma } from '#prisma';
import { readKey, readPrivateKey } from 'openpgp';
import { AppError } from '../adapters/common.ts';
import type { IdentityClient } from '../clients/identity.client.ts';
import type { SecureAudience, SecureRecord, SecureSend } from './secure.types.ts';

type Db = Pick<PrismaClient, '$queryRawUnsafe' | '$executeRawUnsafe'>;
type Member = { user_id: string };
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const columns = `m.id, m.room_id AS "roomId", m.sender_id AS "senderId", m.sender_name AS "senderName", m.client_id AS "clientId", m.envelope,
  m.created_at::text AS "createdAt", m.deleted_at::text AS "deletedAt", (m.attachment IS NOT NULL) AS "hasAttachment",
  (SELECT count(*)::int FROM secure_receipts r WHERE r.message_id=m.id) AS recipients,
  (SELECT count(delivered_at)::int FROM secure_receipts r WHERE r.message_id=m.id) AS delivered,
  (SELECT count(read_at)::int FROM secure_receipts r WHERE r.message_id=m.id) AS seen`;
async function query<T>(db: Db, sql: string, ...args: unknown[]): Promise<T[]> {
  return db.$queryRawUnsafe<T[]>(sql, ...args);
}

export function createSecureService(deps: {
  db: PrismaClient;
  identity: Pick<IdentityClient, 'getUser' | 'getUsers'>;
  notify?: (users: string[], url: string) => Promise<void>;
}) {
  const db = deps.db;
  async function audienceIds(room: string, uid: string, write = false, tx: Db = db) {
    const direct = await query<{ a: string; b: string }>(
      tx,
      'SELECT a,b FROM secure_directs WHERE id=$1::uuid',
      room,
    );
    if (direct[0]) {
      const ids = [direct[0].a, direct[0].b];
      if (!ids.includes(uid))
        throw new AppError('FORBIDDEN', 'This private conversation is not available to you');
      return ids;
    }
    const groups = await query<{ disbanded_at: Date | null }>(
      tx,
      'SELECT disbanded_at FROM groups WHERE id=$1::uuid',
      room,
    );
    if (!groups[0]) throw new AppError('NOT_FOUND', 'Conversation not found');
    const members = await query<Member>(
      tx,
      'SELECT user_id FROM memberships WHERE group_id=$1::uuid ORDER BY user_id',
      room,
    );
    if (!members.some((m) => m.user_id === uid))
      throw new AppError('FORBIDDEN', 'Current group membership required');
    if (write && groups[0].disbanded_at)
      throw new AppError('RULE_VIOLATION', 'This group is read-only');
    return members.map((m) => m.user_id);
  }
  async function active(uid: string, authorization: string) {
    const profile = await deps.identity.getUser(uid, { authorization });
    if (profile.status !== 'ACTIVE')
      throw new AppError('FORBIDDEN', 'An active account is required');
    return profile;
  }
  async function keys(ids: string[], tx: Db = db) {
    return query<{ user_id: string; public_key: string; fingerprint: string }>(
      tx,
      'SELECT user_id,public_key,fingerprint FROM secure_identities WHERE user_id=ANY($1::text[])',
      ids,
    );
  }
  async function record(id: string, tx: Db = db) {
    return (
      await query<SecureRecord>(
        tx,
        `SELECT ${columns} FROM secure_messages m WHERE m.id=$1::uuid`,
        id,
      )
    )[0];
  }
  return {
    audienceIds,
    requireActive: active,
    async historicalKeys(room: string, uid: string, ids: string[]) {
      await audienceIds(room, uid);
      const rows = await query<{ user_id: string; public_key: string; fingerprint: string }>(
        db,
        'SELECT i.user_id,i.public_key,i.fingerprint FROM secure_identities i WHERE i.user_id=ANY($1::text[]) AND EXISTS(SELECT 1 FROM secure_messages m WHERE m.room_id=$2::uuid AND m.sender_id=i.user_id)',
        ids,
        room,
      );
      return rows.map((row) => ({
        userId: row.user_id,
        publicKey: row.public_key,
        fingerprint: row.fingerprint,
      }));
    },
    async passkeys(uid: string) {
      return query<{ credential: string; envelope: unknown }>(
        db,
        'SELECT credential,envelope FROM secure_passkeys WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20',
        uid,
      );
    },
    async savePasskey(uid: string, credential: string, envelope: unknown) {
      const count = await query<{ total: number }>(
        db,
        'SELECT count(*)::int AS total FROM secure_passkeys WHERE user_id=$1',
        uid,
      );
      if (count[0].total >= 20)
        throw new AppError(
          'RULE_VIOLATION',
          'Remove an old restore passkey before adding another.',
        );
      await db.$executeRawUnsafe(
        'INSERT INTO secure_passkeys(user_id,credential,envelope) VALUES($1,$2,$3::jsonb) ON CONFLICT(user_id,credential) DO UPDATE SET envelope=excluded.envelope',
        uid,
        credential,
        JSON.stringify(envelope),
      );
    },
    async removePasskey(uid: string, credential: string) {
      await db.$executeRawUnsafe(
        'DELETE FROM secure_passkeys WHERE user_id=$1 AND credential=$2',
        uid,
        credential,
      );
    },
    async identity(uid: string) {
      const rows = await query<{ publicKey: string; protectedKey: string; fingerprint: string }>(
        db,
        'SELECT public_key AS "publicKey", protected_key AS "protectedKey", fingerprint FROM secure_identities WHERE user_id=$1',
        uid,
      );
      return rows[0] ?? { publicKey: null, protectedKey: null, fingerprint: null };
    },
    async enroll(
      uid: string,
      authorization: string,
      input: { publicKey: string; protectedKey: string },
    ) {
      await active(uid, authorization);
      let publicKey, protectedKey;
      try {
        publicKey = await readKey({ armoredKey: input.publicKey });
        protectedKey = await readPrivateKey({ armoredKey: input.protectedKey });
      } catch {
        throw new AppError('VALIDATION_FAILED', 'Invalid OpenPGP identity');
      }
      if (
        publicKey.isPrivate() ||
        protectedKey.isDecrypted() ||
        publicKey.getFingerprint() !== protectedKey.getFingerprint() ||
        !publicKey.getUserIDs().includes(uid)
      )
        throw new AppError(
          'VALIDATION_FAILED',
          'Use a passphrase-protected identity belonging to your account',
        );
      const fingerprint = publicKey.getFingerprint();
      await db.$executeRawUnsafe(
        'INSERT INTO secure_identities(user_id,public_key,protected_key,fingerprint) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        uid,
        input.publicKey,
        input.protectedKey,
        fingerprint,
      );
      const saved = (await keys([uid]))[0];
      if (saved.fingerprint !== fingerprint)
        throw new AppError(
          'CONFLICT',
          'This account already has chat keys. Link this device using your recovery secret.',
        );
      return { fingerprint };
    },
    async audience(room: string, uid: string, authorization: string): Promise<SecureAudience[]> {
      const ids = await audienceIds(room, uid);
      const [profiles, identities] = await Promise.all([
        deps.identity.getUsers(ids, { authorization }),
        keys(ids),
      ]);
      return ids.map((id) => {
        const key = identities.find((k) => k.user_id === id);
        return {
          userId: id,
          name: profiles.find((p) => p.id === id)?.name ?? 'Member',
          avatarUrl: profiles.find((p) => p.id === id)?.avatarUrl || null,
          publicKey: key?.public_key ?? null,
          fingerprint: key?.fingerprint ?? null,
        };
      });
    },
    async contacts(uid: string, authorization: string) {
      const peers = await query<Member>(
        db,
        `SELECT DISTINCT y.user_id FROM memberships x JOIN memberships y ON x.group_id=y.group_id JOIN groups g ON g.id=x.group_id AND g.disbanded_at IS NULL WHERE x.user_id=$1 AND y.user_id<>$1 LIMIT 500`,
        uid,
      );
      if (!peers.length) return [];
      return (
        await deps.identity.getUsers(
          peers.map((p) => p.user_id),
          { authorization },
        )
      )
        .filter((p) => p.status === 'ACTIVE')
        .map((p) => ({ userId: p.id, name: p.name }));
    },
    async startDirect(uid: string, peer: string, authorization: string) {
      if (uid === peer) throw new AppError('VALIDATION_FAILED', 'Choose another member');
      const [self, other] = await Promise.all([
        active(uid, authorization),
        active(peer, authorization),
      ]);
      const rows = await query<{ id: string }>(
        db,
        `INSERT INTO secure_directs(a,b)
        SELECT least(x.user_id,y.user_id), greatest(x.user_id,y.user_id) FROM memberships x JOIN memberships y ON x.group_id=y.group_id JOIN groups g ON g.id=x.group_id AND g.disbanded_at IS NULL
        WHERE x.user_id=$1 AND y.user_id=$2 LIMIT 1 ON CONFLICT(a,b) DO UPDATE SET a=excluded.a RETURNING id`,
        self.id,
        other.id,
      );
      if (!rows[0])
        throw new AppError('FORBIDDEN', 'Private chats are available with members of your groups');
      return rows[0];
    },
    async directs(uid: string, authorization: string) {
      const rooms = await query<{
        id: string;
        peer: string;
        latestAt: string | null;
        latestSenderId: string | null;
        unread: number;
      }>(
        db,
        `SELECT d.id,CASE WHEN d.a=$1 THEN d.b ELSE d.a END AS peer,
        latest.created_at::text AS "latestAt",latest.sender_id AS "latestSenderId",
        (SELECT count(*)::int FROM secure_receipts r JOIN secure_messages m ON m.id=r.message_id WHERE m.room_id=d.id AND r.user_id=$1 AND r.read_at IS NULL AND m.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM secure_hidden h WHERE h.message_id=m.id AND h.user_id=$1)) AS unread
        FROM secure_directs d LEFT JOIN LATERAL(SELECT m.created_at,m.sender_id FROM secure_messages m WHERE m.room_id=d.id AND m.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM secure_hidden h WHERE h.message_id=m.id AND h.user_id=$1) ORDER BY m.created_at DESC,m.id DESC LIMIT 1)latest ON true
        WHERE d.a=$1 OR d.b=$1 ORDER BY coalesce(latest.created_at,d.created_at) DESC LIMIT 500`,
        uid,
      );
      if (!rooms.length) return [];
      const profiles = await deps.identity.getUsers(
        rooms.map((r) => r.peer),
        { authorization },
      );
      return rooms.map((r) => ({
        ...r,
        name: profiles.find((p) => p.id === r.peer)?.name ?? 'Private conversation',
        avatarUrl: profiles.find((p) => p.id === r.peer)?.avatarUrl || null,
      }));
    },
    async history(room: string, uid: string, before?: string) {
      await audienceIds(room, uid);
      const anchor = before ? await record(before) : null;
      if (before && (!anchor || anchor.roomId !== room))
        throw new AppError('VALIDATION_FAILED', 'Invalid history cursor');
      const rows = await query<SecureRecord>(
        db,
        `SELECT ${columns} FROM secure_messages m WHERE m.room_id=$1::uuid
        AND ($3::uuid IS NULL OR (m.created_at,m.id)<($2::timestamptz,$3::uuid))
        AND NOT EXISTS(SELECT 1 FROM secure_hidden h WHERE h.message_id=m.id AND h.user_id=$4)
        ORDER BY m.created_at DESC,m.id DESC LIMIT 31`,
        room,
        anchor?.createdAt ?? null,
        before ?? null,
        uid,
      );
      const items = rows.slice(0, 30);
      if (items.length)
        await db.$executeRawUnsafe(
          'UPDATE secure_receipts SET delivered_at=coalesce(delivered_at,now()) WHERE user_id=$1 AND message_id=ANY($2::uuid[])',
          uid,
          items.map((m) => m.id),
        );
      return { items, nextCursor: rows.length > 30 ? items.at(-1)!.id : null };
    },
    async send(
      room: string,
      uid: string,
      authorization: string,
      input: SecureSend,
      ticket = false,
    ) {
      // Background tickets are scoped to encrypted writes and never authorize another API.
      const profile = ticket ? null : await active(uid, authorization);
      const attachment = input.attachment ? Buffer.from(input.attachment, 'base64') : null;
      if (attachment && (!attachment.length || attachment.length > 9000000))
        throw new AppError('VALIDATION_FAILED', 'Attachment exceeds the encrypted size limit');
      const digest = hash(
        JSON.stringify(input.envelope) + ':' + (attachment ? hash(attachment) : ''),
      );
      const result = await db.$transaction(async (tx: Prisma.TransactionClient) => {
        await tx.$executeRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
          `${room}:${uid}:${input.clientId}`,
        );
        // Hold membership rows while binding the encrypted audience to this write.
        await tx.$queryRawUnsafe('SELECT id FROM groups WHERE id=$1::uuid FOR SHARE', room);
        await tx.$queryRawUnsafe(
          'SELECT id FROM memberships WHERE group_id=$1::uuid FOR SHARE',
          room,
        );
        const ids = await audienceIds(room, uid, true, tx);
        const prior = await query<{ id: string; digest: string }>(
          tx,
          'SELECT id,digest FROM secure_messages WHERE room_id=$1::uuid AND sender_id=$2 AND client_id=$3::uuid',
          room,
          uid,
          input.clientId,
        );
        if (prior[0]) {
          if (prior[0].digest !== digest)
            throw new AppError('CONFLICT', 'Message retry details changed');
          return { message: await record(prior[0].id, tx), replay: true, ids };
        }
        const identities = await keys(ids, tx);
        const actual = [...input.envelope.recipients].sort((a, b) =>
          a.userId.localeCompare(b.userId),
        );
        const expected = identities
          .map((k) => ({ userId: k.user_id, fingerprint: k.fingerprint }))
          .sort((a, b) => a.userId.localeCompare(b.userId));
        if (identities.length !== ids.length || JSON.stringify(actual) !== JSON.stringify(expected))
          throw new AppError(
            'CONFLICT',
            'Conversation members or keys changed. Review the audience before sending again.',
          );
        const rows = await query<{ id: string }>(
          tx,
          'INSERT INTO secure_messages(room_id,sender_id,sender_name,client_id,envelope,attachment,digest) VALUES($1::uuid,$2,$3,$4::uuid,$5::jsonb,$6,$7) RETURNING id',
          room,
          uid,
          profile?.name ?? 'Member',
          input.clientId,
          JSON.stringify(input.envelope),
          attachment,
          digest,
        );
        for (const recipient of ids.filter((id) => id !== uid))
          await tx.$executeRawUnsafe(
            'INSERT INTO secure_receipts(message_id,user_id) VALUES($1::uuid,$2)',
            rows[0].id,
            recipient,
          );
        return { message: await record(rows[0].id, tx), replay: false, ids };
      });
      if (!result.replay)
        void deps
          .notify?.(
            result.ids.filter((id) => id !== uid),
            `/secure/${room}`,
          )
          .catch(() => {});
      return { message: result.message, replay: result.replay };
    },
    async attachment(room: string, id: string, uid: string) {
      await audienceIds(room, uid);
      const rows = await query<{ attachment: Uint8Array }>(
        db,
        'SELECT attachment FROM secure_messages m WHERE id=$1::uuid AND room_id=$2::uuid AND deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM secure_hidden h WHERE h.message_id=m.id AND h.user_id=$3)',
        id,
        room,
        uid,
      );
      if (!rows[0]?.attachment) throw new AppError('NOT_FOUND', 'Attachment not found');
      return Buffer.from(rows[0].attachment);
    },
    async read(room: string, uid: string, ids: string[]) {
      await audienceIds(room, uid);
      await db.$executeRawUnsafe(
        `UPDATE secure_receipts SET delivered_at=coalesce(delivered_at,now()),read_at=coalesce(read_at,now()) WHERE user_id=$1 AND message_id=ANY($2::uuid[]) AND message_id IN(SELECT id FROM secure_messages WHERE room_id=$3::uuid)`,
        uid,
        ids,
        room,
      );
    },
    async remove(room: string, id: string, uid: string, everyone: boolean) {
      await audienceIds(room, uid);
      const message = await record(id);
      if (!message || message.roomId !== room) throw new AppError('NOT_FOUND', 'Message not found');
      if (everyone) {
        if (message.senderId !== uid)
          throw new AppError('FORBIDDEN', 'Only the sender can delete a message for everyone');
        await db.$executeRawUnsafe(
          'UPDATE secure_messages SET deleted_at=coalesce(deleted_at,now()),envelope=NULL,attachment=NULL WHERE id=$1::uuid',
          id,
        );
      } else
        await db.$executeRawUnsafe(
          'INSERT INTO secure_hidden(message_id,user_id) VALUES($1::uuid,$2) ON CONFLICT DO NOTHING',
          id,
          uid,
        );
    },
    async ticket(uid: string, authorization = '') {
      const token = randomBytes(32).toString('base64url');
      let expiresAt = new Date(Date.now() + 86400000);
      if (authorization) {
        try {
          const claims = JSON.parse(
            Buffer.from(authorization.replace(/^Bearer /, '').split('.')[1], 'base64url').toString(
              'utf8',
            ),
          );
          if (!Number.isFinite(claims.exp)) throw new Error('Missing expiry');
          expiresAt = new Date(Math.min(expiresAt.getTime(), Number(claims.exp) * 1000));
        } catch {
          expiresAt = new Date(Date.now() + 60000);
        }
      }
      await db.$executeRawUnsafe(
        'DELETE FROM secure_tickets WHERE expires_at<now() OR revoked_at IS NOT NULL',
      );
      await db.$executeRawUnsafe(
        'INSERT INTO secure_tickets(digest,user_id,expires_at,identity_authorization) VALUES($1,$2,$3,$4)',
        hash(token),
        uid,
        expiresAt,
        authorization,
      );
      return { token, expiresAt: expiresAt.toISOString() };
    },
    async ticketUser(token: string) {
      const rows = await query<{ user_id: string; authorization: string }>(
        db,
        'SELECT user_id,identity_authorization AS "authorization" FROM secure_tickets WHERE digest=$1 AND revoked_at IS NULL AND expires_at>now()',
        hash(token),
      );
      if (!rows[0])
        throw new AppError(
          'UNAUTHORIZED',
          'Background authorization expired. Open Kokom to sign in.',
        );
      await active(rows[0].user_id, rows[0].authorization);
      return rows[0].user_id;
    },
    async revoke(uid: string) {
      await db.$executeRawUnsafe(
        'UPDATE secure_tickets SET revoked_at=now() WHERE user_id=$1',
        uid,
      );
    },
  };
}
export type SecureService = ReturnType<typeof createSecureService>;
