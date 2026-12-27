import type { Prisma, PrismaClient } from '@prisma/client';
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
        return { record, replay: false };
      });
    },
  };
}
