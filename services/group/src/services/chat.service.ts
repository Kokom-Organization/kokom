import { createHash } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import type { AuthenticatedUser } from '@kokom/auth-verify';
import { AppError } from '../adapters/common.ts';
import type { GroupRepository } from '../repositories/group.repo.ts';
import type { ChatRecord, ChatRepository } from '../repositories/chat.repo.ts';
import type { IdentityClient } from '../clients/identity.client.ts';
import type { PhotoRepository } from '../repositories/photo.repo.ts';

export type SharedKind = 'PHOTO' | 'EXPENSE' | 'EVENT' | 'LOCATION';
export type SharedItem = {
  id: string;
  title: string;
  mimeType?: string;
  sizeBytes?: number;
  totalCents?: number;
  startsAt?: string;
};

export const MAX_VOICE_BYTES = 1000000;
export const MAX_VOICE_DURATION_MS = 120000;
export const VOICE_MIME_TYPES = new Set(['audio/webm', 'audio/ogg', 'audio/mp4']);
function publicMessage(row: ChatRecord) {
  return {
    id: row.id,
    groupId: row.groupId,
    senderId: row.senderId,
    senderName: row.senderName,
    clientMessageId: row.clientMessageId,
    type: row.kind,
    text: row.text,
    shared: row.sharedData ?? null,
    createdAt: row.createdAt.toISOString(),
    voice:
      row.kind === 'VOICE'
        ? {
            mimeType: row.voiceMimeType,
            durationMs: row.voiceDurationMs,
            sizeBytes: row.voiceSizeBytes,
          }
        : null,
  };
}
export function createChatService(deps: {
  repo: ChatRepository;
  groups: Pick<GroupRepository, 'findGroupById' | 'findMembership'>;
  identity: Pick<IdentityClient, 'getUser'>;
  photos?: Pick<PhotoRepository, 'findById'>;
  resolveShared?: (
    kind: 'EXPENSE' | 'EVENT',
    id: string,
    groupId: string,
    authorization: string,
  ) => Promise<SharedItem>;
}) {
  const streams = new Set<() => void>();
  async function withReceipts(rows: ChatRecord[]) {
    const counts = new Map(
      (await deps.repo.receiptCounts(rows.map((row) => row.id))).map((row) => [row.messageId, row]),
    );
    return rows.map((row) => {
      const receipt = counts.get(row.id);
      return {
        ...publicMessage(row),
        recipients: receipt?.recipients ?? 0,
        delivered: receipt?.delivered ?? 0,
        seen: receipt?.seen ?? 0,
      };
    });
  }
  async function authorize(groupId: string, userId: string, write = false) {
    const group = await deps.groups.findGroupById(groupId);
    if (!group) throw new AppError('NOT_FOUND', 'Group not found');
    if (!(await deps.groups.findMembership(groupId, userId)))
      throw new AppError('FORBIDDEN', 'Current group membership required');
    if (write && group.disbandedAt) throw new AppError('RULE_VIOLATION', 'This group is read-only');
  }
  async function sender(user: AuthenticatedUser, authorization: string) {
    const profile = await deps.identity.getUser(user.id, { authorization });
    if (profile.status !== 'ACTIVE')
      throw new AppError('FORBIDDEN', 'An active account is required');
    return profile.name || 'Group member';
  }
  return {
    authorize,
    async acknowledge(groupId: string, user: AuthenticatedUser, ids: string[], read: boolean) {
      await authorize(groupId, user.id);
      await deps.repo.acknowledge(groupId, user.id, [...new Set(ids)], read);
    },
    async previews(user: AuthenticatedUser, groupIds: string[]) {
      const rows = await deps.repo.previews(user.id, groupIds);
      return {
        items: rows.map((row) => ({
          groupId: row.groupId,
          message: row.message ? publicMessage(row.message) : null,
        })),
      };
    },
    async list(
      groupId: string,
      user: AuthenticatedUser,
      before?: string,
      limit = 30,
      kind?: string,
    ) {
      await authorize(groupId, user.id);
      const rows = await deps.repo.list(groupId, before, limit, kind);
      return {
        items: await withReceipts(rows.slice(0, limit)),
        nextCursor: rows.length > limit ? rows[limit - 1].id : null,
      };
    },
    async text(
      groupId: string,
      user: AuthenticatedUser,
      authorization: string,
      input: { clientMessageId: string; text: string },
    ) {
      await authorize(groupId, user.id, true);
      const text = input.text.trim();
      if (!text || text.length > 4000)
        throw new AppError('VALIDATION_FAILED', 'Write a message of 1 to 4000 characters');
      const result = await deps.repo.create({
        groupId,
        senderId: user.id,
        senderName: await sender(user, authorization),
        clientMessageId: input.clientMessageId,
        kind: 'TEXT',
        text,
        fingerprint: createHash('sha256')
          .update(JSON.stringify(['TEXT', text]))
          .digest('hex'),
      });
      return { message: (await withReceipts([result.record]))[0], replay: result.replay };
    },
    async voice(
      groupId: string,
      user: AuthenticatedUser,
      authorization: string,
      input: { clientMessageId: string; data: Buffer; mimeType: string; durationMs: number },
    ) {
      await authorize(groupId, user.id, true);
      if (
        !VOICE_MIME_TYPES.has(input.mimeType) ||
        !input.data.length ||
        input.data.length > MAX_VOICE_BYTES ||
        !Number.isInteger(input.durationMs) ||
        input.durationMs < 1 ||
        input.durationMs > MAX_VOICE_DURATION_MS
      )
        throw new AppError(
          'VALIDATION_FAILED',
          'Voice notes must be WebM, Ogg or MP4, at most 1 MB and 2 minutes',
        );
      let detected;
      try {
        detected = await fileTypeFromBuffer(input.data);
      } catch {
        /* Invalid container. */
      }
      const accepted: Record<string, string[]> = {
        'audio/webm': ['video/webm', 'audio/webm'],
        'audio/ogg': ['audio/ogg', 'application/ogg'],
        'audio/mp4': ['video/mp4', 'audio/mp4', 'video/x-m4v'],
      };
      if (!detected || !accepted[input.mimeType].includes(detected.mime))
        throw new AppError('VALIDATION_FAILED', 'The recording does not match its audio container');
      const fingerprint = createHash('sha256')
        .update(JSON.stringify(['VOICE', input.mimeType, input.durationMs]))
        .update(input.data)
        .digest('hex');
      const result = await deps.repo.create({
        groupId,
        senderId: user.id,
        senderName: await sender(user, authorization),
        clientMessageId: input.clientMessageId,
        kind: 'VOICE',
        voiceData: input.data,
        voiceMimeType: input.mimeType,
        voiceDurationMs: input.durationMs,
        voiceSizeBytes: input.data.length,
        fingerprint,
      });
      return { message: (await withReceipts([result.record]))[0], replay: result.replay };
    },
    async shared(
      groupId: string,
      user: AuthenticatedUser,
      authorization: string,
      input: { clientMessageId: string; kind: SharedKind; id: string },
    ) {
      await authorize(groupId, user.id, true);
      let data: SharedItem;
      if (input.kind === 'PHOTO') {
        const photo = await deps.photos?.findById(input.id);
        if (!photo || photo.deletedAt || photo.groupId !== groupId)
          throw new AppError('NOT_FOUND', 'Photo not found in this group');
        data = {
          id: photo.id,
          title: 'Photo',
          mimeType: photo.mimeType,
          sizeBytes: photo.sizeBytes,
        };
      } else if (input.kind === 'LOCATION') {
        if (input.id !== groupId)
          throw new AppError('VALIDATION_FAILED', 'Location must belong to this group');
        // Coordinates stay in expiring Location storage, never in permanent chat history.
        data = { id: groupId, title: 'Live location' };
      } else {
        if (!deps.resolveShared) throw new AppError('INTERNAL', 'Shared items are not configured');
        data = await deps.resolveShared(input.kind, input.id, groupId, authorization);
      }
      const result = await deps.repo.create({
        groupId,
        senderId: user.id,
        senderName: await sender(user, authorization),
        clientMessageId: input.clientMessageId,
        kind: input.kind,
        sharedData: data,
        fingerprint: createHash('sha256')
          .update(JSON.stringify([input.kind, input.id]))
          .digest('hex'),
      });
      return { message: (await withReceipts([result.record]))[0], replay: result.replay };
    },
    async audio(id: string, user: AuthenticatedUser) {
      const row = await deps.repo.find(id);
      if (!row || row.kind !== 'VOICE' || !row.voiceData)
        throw new AppError('NOT_FOUND', 'Voice note not found');
      await authorize(row.groupId, user.id);
      return { data: Buffer.from(row.voiceData), mimeType: row.voiceMimeType! };
    },
    latestId: (groupId: string) => deps.repo.latestId(groupId),
    registerStream(close: () => void) {
      streams.add(close);
      return () => {
        streams.delete(close);
      };
    },
    close() {
      for (const close of [...streams]) close();
    },
  };
}
export type ChatService = ReturnType<typeof createChatService>;
