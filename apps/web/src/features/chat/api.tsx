import { createContext, useContext } from 'react';
import { requestJson, type HttpClientOptions } from '../groups/http-client.ts';
import type { GroupApi } from '../groups/types.ts';

export type Message = {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  clientMessageId: string;
  type: MessageKind;
  shared?: SharedItem | null;
  text: string | null;
  createdAt: string;
  recipients?: number;
  delivered?: number;
  seen?: number;
  voice: { mimeType: string; durationMs: number; sizeBytes: number } | null;
};
export type MessagePage = { items: Message[]; nextCursor: string | null };
export type ConversationPreview = Pick<
  Message,
  'id' | 'groupId' | 'senderId' | 'senderName' | 'text' | 'createdAt'
> & { type: MessageKind | 'ENCRYPTED' };
export type SharedKind = 'PHOTO' | 'EXPENSE' | 'EVENT' | 'LOCATION';
export type MessageKind = 'TEXT' | 'VOICE' | SharedKind;
export type SharedItem = {
  id: string;
  title: string;
  mimeType?: string;
  sizeBytes?: number;
  totalCents?: number;
  startsAt?: string;
};
export type Draft = {
  clientMessageId: string;
  text?: string;
  audio?: Blob;
  durationMs?: number;
  shared?: { kind: SharedKind; id: string };
};
// randomUUID is restricted to secure contexts; LAN text chat also works over HTTP.
export function messageId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export interface ChatApi {
  acknowledge(groupId: string, ids: string[], state: 'delivered' | 'read'): Promise<void>;
  previews(
    groupIds: string[],
  ): Promise<{ items: Array<{ groupId: string; message: ConversationPreview | null }> }>;
  list(groupId: string, before?: string, kind?: MessageKind): Promise<MessagePage>;
  send(groupId: string, draft: Draft): Promise<Message>;
  audio(id: string): Promise<Blob>;
  watch(groupId: string, refresh: () => void, signal: AbortSignal): Promise<void>;
}
export const ChatContext = createContext<ChatApi | null>(null);
export function useChatApi() {
  const api = useContext(ChatContext);
  if (!api) throw new Error('Chat provider required');
  return api;
}
export function createHttpChatApi(options: HttpClientOptions): ChatApi {
  async function raw(path: string, init: RequestInit = {}) {
    const token = options.getAccessToken();
    const response = await (options.fetchImpl ?? fetch)(
      options.baseUrl.replace(/\/+$/, '') + path,
      {
        ...init,
        headers: {
          ...options.headers,
          ...(token
            ? { Authorization: token.startsWith('Bearer ') ? token : `Bearer ${token}` }
            : {}),
          ...init.headers,
        },
      },
    );
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.error?.message ?? `Chat request failed (${response.status})`);
    }
    return response;
  }
  return {
    acknowledge: (id, ids, state) =>
      requestJson<void>(options, 'POST', `/api/groups/${id}/messages/receipts`, { ids, state }),
    previews: (groupIds) => requestJson(options, 'POST', '/api/groups/chat/previews', { groupIds }),
    list: (id, before, kind) =>
      requestJson(
        options,
        'GET',
        `/api/groups/${id}/messages${before || kind ? `?${new URLSearchParams({ ...(before ? { before } : {}), ...(kind ? { kind } : {}) })}` : ''}`,
      ),
    async send(id, draft) {
      if (draft.shared)
        return requestJson(options, 'POST', `/api/groups/${id}/messages/shared`, {
          clientMessageId: draft.clientMessageId,
          ...draft.shared,
        });
      if (!draft.audio)
        return requestJson(options, 'POST', `/api/groups/${id}/messages`, {
          clientMessageId: draft.clientMessageId,
          text: draft.text,
        });
      const response = await raw(`/api/groups/${id}/messages/voice`, {
        method: 'POST',
        headers: {
          'Content-Type': draft.audio.type.split(';')[0],
          'Idempotency-Key': draft.clientMessageId,
          'X-Voice-Duration-Ms': String(draft.durationMs),
        },
        body: draft.audio,
      });
      return response.json();
    },
    async audio(id) {
      return (await raw(`/api/messages/${id}/voice`)).blob();
    },
    async watch(id, refresh, signal) {
      const response = await raw(`/api/groups/${id}/messages/stream`, { signal });
      if (!response.body) throw new Error('Live updates unavailable');
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let pending = '';
      try {
        while (!signal.aborted) {
          const chunk = await reader.read();
          if (chunk.done) break;
          pending += decoder.decode(chunk.value, { stream: true });
          const events = pending.split('\n\n');
          pending = events.pop() ?? '';
          for (const event of events)
            if (
              event
                .split('\n')
                .some((line) => line.startsWith('data:') && line.includes('"refresh"'))
            )
              refresh();
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    },
  };
}
export function createFakeChatApi(
  groups: GroupApi,
  resolveShared?: (kind: 'EXPENSE' | 'EVENT', id: string, groupId: string) => Promise<SharedItem>,
): ChatApi {
  const messages: Message[] = [],
    audio = new Map<string, Blob>(),
    listeners = new Set<() => void>();
  const receipts = new Map<string, Map<string, { delivered: boolean; read: boolean }>>();
  async function authorize(id: string) {
    const group = await groups.getGroup(id);
    const members = await groups.listMembers(id, undefined, 100);
    if (!members.items.some((m) => m.userId === groups.getCurrentUser().id))
      throw new Error('Current group membership required');
    return group;
  }
  return {
    async acknowledge(id, ids, state) {
      await authorize(id);
      for (const message of messages.filter((m) => m.groupId === id && ids.includes(m.id))) {
        const audience = receipts.get(message.id);
        const own = audience?.get(groups.getCurrentUser().id);
        if (!own || !audience) continue;
        own.delivered = true;
        if (state === 'read') own.read = true;
        message.delivered = [...audience.values()].filter((r) => r.delivered).length;
        message.seen = [...audience.values()].filter((r) => r.read).length;
      }
      listeners.forEach((fn) => fn());
    },
    async previews(groupIds) {
      const items: Array<{ groupId: string; message: Message | null }> = [];
      for (const groupId of groupIds) {
        try {
          await authorize(groupId);
        } catch {
          continue;
        }
        items.push({
          groupId,
          message: messages.filter((m) => m.groupId === groupId).at(-1) ?? null,
        });
      }
      return { items };
    },
    async list(id, before, kind) {
      await authorize(id);
      const all = messages
        .filter((m) => m.groupId === id && (!kind || m.type === kind))
        .slice()
        .reverse();
      const offset = before ? all.findIndex((m) => m.id === before) + 1 : 0;
      const items = all.slice(offset, offset + 30).map((message) => ({ ...message }));
      return { items, nextCursor: all.length > offset + 30 ? items.at(-1)!.id : null };
    },
    async send(id, draft) {
      const group = await authorize(id);
      if (group.disbandedAt) throw new Error('This group is read-only');
      const user = groups.getCurrentUser();
      const prior = messages.find(
        (m) =>
          m.groupId === id && m.senderId === user.id && m.clientMessageId === draft.clientMessageId,
      );
      if (prior) return prior;
      let shared: SharedItem | null = null;
      if (draft.shared?.kind === 'PHOTO') {
        let cursor: string | undefined;
        do {
          const page = await groups.listPhotos(id, cursor, 100);
          const photo = page.items.find((item) => item.id === draft.shared!.id);
          if (photo) {
            shared = {
              id: photo.id,
              title: 'Photo',
              mimeType: photo.mimeType,
              sizeBytes: photo.sizeBytes,
            };
            break;
          }
          cursor = page.nextCursor || undefined;
        } while (cursor);
        if (!shared) throw new Error('Photo not found in this group.');
      } else if (draft.shared?.kind === 'LOCATION') {
        if (draft.shared.id !== id) throw new Error('Location must belong to this group.');
        shared = { id, title: 'Live location' };
      } else if (draft.shared) {
        if (!resolveShared) throw new Error('Shared items are unavailable.');
        shared = await resolveShared(draft.shared.kind, draft.shared.id, id);
      }
      const message: Message = {
        id: messageId(),
        groupId: id,
        senderId: user.id,
        senderName: user.name,
        clientMessageId: draft.clientMessageId,
        type: draft.shared?.kind ?? (draft.audio ? 'VOICE' : 'TEXT'),
        shared,
        text: draft.text ?? null,
        createdAt: new Date().toISOString(),
        recipients: 0,
        delivered: 0,
        seen: 0,
        voice: draft.audio
          ? {
              mimeType: draft.audio.type,
              durationMs: draft.durationMs!,
              sizeBytes: draft.audio.size,
            }
          : null,
      };
      messages.push(message);
      const audience = new Map(
        (await groups.listMembers(id, undefined, 100)).items
          .filter((member) => member.userId !== user.id)
          .map((member) => [member.userId, { delivered: false, read: false }]),
      );
      receipts.set(message.id, audience);
      message.recipients = audience.size;
      if (draft.audio) audio.set(message.id, draft.audio);
      listeners.forEach((fn) => fn());
      return { ...message };
    },
    async audio(id) {
      const message = messages.find((m) => m.id === id);
      if (!message) throw new Error('Voice note not found');
      await authorize(message.groupId);
      return audio.get(id)!;
    },
    async watch(id, refresh, signal) {
      await authorize(id);
      listeners.add(refresh);
      await new Promise<void>((resolve) => {
        if (signal.aborted) resolve();
        else signal.addEventListener('abort', () => resolve(), { once: true });
      });
      listeners.delete(refresh);
    },
  };
}
