import type { Prisma, PrismaClient } from '#prisma';
import { AppError } from '../adapters/common.ts';

export type ChatRecord = {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  clientMessageId: string;
  kind: string;
  text: string | null;
  sharedData: Prisma.JsonValue | null;
  voiceMimeType: string | null;
  voiceDurationMs: number | null;
  voiceSizeBytes: number | null;
  createdAt: Date;
};
export type ChatWrite = {
  groupId: string;
  senderId: string;
  senderName: string;
  clientMessageId: string;
  kind: 'TEXT' | 'VOICE' | 'PHOTO' | 'EXPENSE' | 'EVENT' | 'LOCATION';
  sharedData?: Prisma.InputJsonObject;
  text?: string;
  voiceData?: Buffer;
  voiceMimeType?: string;
  voiceDurationMs?: number;
  voiceSizeBytes?: number;
  fingerprint: string;
};
export interface ChatRepository {
  receiptCounts(
    ids: string[],
  ): Promise<Array<{ messageId: string; recipients: number; delivered: number; seen: number }>>;
  acknowledge(groupId: string, userId: string, ids: string[], read: boolean): Promise<void>;
  previews(
    userId: string,
    groupIds: string[],
  ): Promise<Array<{ groupId: string; message: ChatRecord | null }>>;
  list(
    groupId: string,
    before: string | undefined,
    limit: number,
    kind?: string,
  ): Promise<ChatRecord[]>;
  latestId(groupId: string): Promise<string | null>;
  find(id: string): Promise<(ChatRecord & { voiceData: Uint8Array | null }) | null>;
  create(input: ChatWrite): Promise<{ record: ChatRecord; replay: boolean }>;
}
const projection = {
  id: true,
  groupId: true,
  senderId: true,
  senderName: true,
  clientMessageId: true,
  kind: true,
  text: true,
  sharedData: true,
  voiceMimeType: true,
  voiceDurationMs: true,
  voiceSizeBytes: true,
  createdAt: true,
} as const;
export function createChatRepository(db: PrismaClient): ChatRepository {
  return {
    async receiptCounts(ids) {
      if (!ids.length) return [];
      return db.$queryRawUnsafe<
        Array<{ messageId: string; recipients: number; delivered: number; seen: number }>
      >(
        `SELECT message_id AS "messageId",count(*)::int AS recipients,count(delivered_at)::int AS delivered,count(read_at)::int AS seen FROM chat_message_receipts WHERE message_id=ANY($1::uuid[]) GROUP BY message_id`,
        ids,
      );
    },
    async acknowledge(groupId, userId, ids, read) {
      if (!ids.length) return;
      await db.$executeRawUnsafe(
        `UPDATE chat_message_receipts r SET delivered_at=coalesce(r.delivered_at,now()),read_at=CASE WHEN $4::boolean THEN coalesce(r.read_at,now()) ELSE r.read_at END FROM chat_messages m WHERE r.message_id=m.id AND m.group_id=$1::uuid AND r.user_id=$2 AND m.id=ANY($3::uuid[]) AND EXISTS(SELECT 1 FROM memberships s WHERE s.group_id=m.group_id AND s.user_id=$2)`,
        groupId,
        userId,
        ids,
        read,
      );
    },
    async previews(userId, groupIds) {
      const rows = await db.group.findMany({
        where: { id: { in: groupIds }, memberships: { some: { userId } } },
        select: {
          id: true,
          chatMessages: {
            select: projection,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: 1,
          },
        },
      });
      const encrypted = await db.$queryRawUnsafe<
        Array<{
          id: string;
          groupId: string;
          senderId: string;
          senderName: string;
          clientMessageId: string;
          createdAt: Date;
        }>
      >(
        `SELECT DISTINCT ON(m.room_id) m.id,m.room_id AS "groupId",m.sender_id AS "senderId",m.sender_name AS "senderName",m.client_id AS "clientMessageId",m.created_at AS "createdAt"
        FROM secure_messages m JOIN memberships s ON s.group_id=m.room_id AND s.user_id=$1
        WHERE m.room_id=ANY($2::uuid[]) AND m.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM secure_hidden h WHERE h.message_id=m.id AND h.user_id=$1)
        ORDER BY m.room_id,m.created_at DESC,m.id DESC`,
        userId,
        groupIds,
      );
      return rows.map((row) => {
        const legacy = row.chatMessages[0] ?? null;
        const latest = encrypted.find((m) => m.groupId === row.id);
        const message: ChatRecord | null =
          latest && (!legacy || latest.createdAt > legacy.createdAt)
            ? {
                ...latest,
                kind: 'ENCRYPTED',
                text: null,
                sharedData: null,
                voiceMimeType: null,
                voiceDurationMs: null,
                voiceSizeBytes: null,
              }
            : legacy;
        return { groupId: row.id, message };
      });
    },
    async list(groupId, before, limit, kind) {
      const anchor = before
        ? await db.chatMessage.findFirst({
            where: { id: before, groupId, ...(kind ? { kind } : {}) },
            select: { createdAt: true, id: true },
          })
        : null;
      if (before && !anchor) throw new AppError('VALIDATION_FAILED', 'Unknown chat cursor');
      return db.chatMessage.findMany({
        where: {
          groupId,
          ...(kind ? { kind } : {}),
          ...(anchor
            ? {
                OR: [
                  { createdAt: { lt: anchor.createdAt } },
                  { createdAt: anchor.createdAt, id: { lt: anchor.id } },
                ],
              }
            : {}),
        },
        select: projection,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
    },
    async latestId(groupId) {
      return (
        (
          await db.chatMessage.findFirst({
            where: { groupId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { id: true },
          })
        )?.id ?? null
      );
    },
    find: (id) =>
      db.chatMessage.findUnique({ where: { id }, select: { ...projection, voiceData: true } }),
    async create(input) {
      return db.$transaction(async (tx) => {
        // Serialize retries before checking the uniqueness scope and payload.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.groupId + ':' + input.senderId + ':' + input.clientMessageId}, 0))`;
        await tx.$queryRaw`SELECT id FROM groups WHERE id = ${input.groupId}::uuid FOR SHARE`;
        const group = await tx.group.findUnique({ where: { id: input.groupId } });
        if (!group) throw new AppError('NOT_FOUND', 'Group not found');
        await tx.$queryRaw`SELECT id FROM memberships WHERE group_id = ${input.groupId}::uuid AND user_id = ${input.senderId} FOR SHARE`;
        const member = await tx.membership.findUnique({
          where: { groupId_userId: { groupId: input.groupId, userId: input.senderId } },
        });
        if (!member) throw new AppError('FORBIDDEN', 'Current group membership required');
        const prior = await tx.chatMessage.findUnique({
          where: {
            groupId_senderId_clientMessageId: {
              groupId: input.groupId,
              senderId: input.senderId,
              clientMessageId: input.clientMessageId,
            },
          },
          select: { ...projection, fingerprint: true },
        });
        if (prior) {
          if (prior.fingerprint !== input.fingerprint)
            throw new AppError('CONFLICT', 'Message retry details changed');
          return { record: prior, replay: true };
        }
        if (group.disbandedAt) throw new AppError('RULE_VIOLATION', 'This group is read-only');
        const record = await tx.chatMessage.create({ data: input, select: projection });
        await tx.$executeRawUnsafe(
          `INSERT INTO chat_message_receipts(message_id,user_id) SELECT $1::uuid,user_id FROM memberships WHERE group_id=$2::uuid AND user_id<>$3 ON CONFLICT DO NOTHING`,
          record.id,
          input.groupId,
          input.senderId,
        );
        return { record, replay: false };
      });
    },
  };
}
