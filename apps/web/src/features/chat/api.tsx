import { createContext, useContext } from 'react';
import { requestJson, type HttpClientOptions } from '../groups/http-client.ts';
import type { GroupApi } from '../groups/types.ts';

export type Message = {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  clientMessageId: string;
  type: 'TEXT' | 'VOICE';
  text: string | null;
  createdAt: string;
  voice: { mimeType: string; durationMs: number; sizeBytes: number } | null;
};
export type MessagePage = { items: Message[]; nextCursor: string | null };
export type Draft = { clientMessageId: string; text?: string; audio?: Blob; durationMs?: number };
// randomUUID is restricted to secure contexts; LAN text chat also works over HTTP.
export function messageId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export interface ChatApi {
  list(groupId: string, before?: string): Promise<MessagePage>;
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
    list: (id, before) =>
      requestJson(
        options,
        'GET',
        `/api/groups/${id}/messages${before ? `?before=${encodeURIComponent(before)}` : ''}`,
      ),
    async send(id, draft) {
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
export function createFakeChatApi(groups: GroupApi): ChatApi {
  const messages: Message[] = [],
    audio = new Map<string, Blob>(),
    listeners = new Set<() => void>();
  async function authorize(id: string) {
    const group = await groups.getGroup(id);
    const members = await groups.listMembers(id, undefined, 100);
    if (!members.items.some((m) => m.userId === groups.getCurrentUser().id))
      throw new Error('Current group membership required');
    return group;
  }
  return {
    async list(id, before) {
      await authorize(id);
      const all = messages
        .filter((m) => m.groupId === id)
        .slice()
        .reverse();
      const offset = before ? all.findIndex((m) => m.id === before) + 1 : 0;
      const items = all.slice(offset, offset + 30);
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
      const message: Message = {
        id: messageId(),
        groupId: id,
        senderId: user.id,
        senderName: user.name,
        clientMessageId: draft.clientMessageId,
        type: draft.audio ? 'VOICE' : 'TEXT',
        text: draft.text ?? null,
        createdAt: new Date().toISOString(),
        voice: draft.audio
          ? {
              mimeType: draft.audio.type,
              durationMs: draft.durationMs!,
              sizeBytes: draft.audio.size,
            }
          : null,
      };
      messages.push(message);
      if (draft.audio) audio.set(message.id, draft.audio);
      listeners.forEach((fn) => fn());
      return message;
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
