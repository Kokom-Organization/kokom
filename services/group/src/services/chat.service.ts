import { createHash } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import type { AuthenticatedUser } from '@kokom/auth-verify';
import { AppError } from '../adapters/common.ts';
import type { GroupRepository } from '../repositories/group.repo.ts';
import type { ChatRecord, ChatRepository } from '../repositories/chat.repo.ts';
import type { IdentityClient } from '../clients/identity.client.ts';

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
}) {
  const streams = new Set<() => void>();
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
    async list(groupId: string, user: AuthenticatedUser, before?: string, limit = 30) {
      await authorize(groupId, user.id);
      const rows = await deps.repo.list(groupId, before, limit);
      return {
        items: rows.slice(0, limit).map(publicMessage),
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
      return { message: publicMessage(result.record), replay: result.replay };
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
      return { message: publicMessage(result.record), replay: result.replay };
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
