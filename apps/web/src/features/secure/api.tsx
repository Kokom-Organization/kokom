import { createContext, useContext } from 'react';
import { requestJson, decodeJwtUser, type HttpClientOptions } from '../groups/http-client.ts';
import type { Audience, Identity, SecureDraft, SecureMessage } from './types.ts';

export function createSecureApi(options: HttpClientOptions) {
  const json = <T,>(method: string, path: string, body?: unknown) =>
    requestJson<T>(options, method, `/api/secure${path}`, body);
  return {
    ownsSession: (uid: string) =>
      import.meta.env?.VITE_API_MODE === 'fake' ||
      decodeJwtUser(options.getAccessToken())?.id === uid,
    historicalKeys: async (room: string, ids: string[]) =>
      (
        await json<{ items: Array<Pick<Audience, 'userId' | 'publicKey' | 'fingerprint'>> }>(
          'POST',
          `/rooms/${room}/identities`,
          { ids },
        )
      ).items,
    passkeys: async () =>
      (
        await json<{
          items: Array<{
            credential: string;
            envelope: { salt: string; iv: string; bytes: string; origin: string };
          }>;
        }>('GET', '/passkeys')
      ).items,
    savePasskey: (
      credential: string,
      envelope: { salt: string; iv: string; bytes: string; origin: string },
    ) => json<void>('POST', '/passkeys', { credential, envelope }),
    removePasskey: (credential: string) =>
      json<void>('DELETE', `/passkeys/${encodeURIComponent(credential)}`),
    identity: () => json<Identity>('GET', '/identity'),
    enroll: (input: { publicKey: string; protectedKey: string }) =>
      json<{ fingerprint: string }>('POST', '/identity', input),
    audience: async (id: string) =>
      (await json<{ items: Audience[] }>('GET', `/rooms/${id}/audience`)).items,
    contacts: async () =>
      (await json<{ items: Array<{ userId: string; name: string }> }>('GET', '/contacts')).items,
    directs: async () =>
      (
        await json<{
          items: Array<{
            id: string;
            peer: string;
            avatarUrl?: string | null;
            name: string;
            latestAt?: string | null;
            latestSenderId?: string | null;
            unread?: number;
          }>;
        }>('GET', '/directs')
      ).items,
    startDirect: (peer: string) => json<{ id: string }>('POST', '/directs', { peer }),
    history: (room: string, before?: string) =>
      json<{ items: SecureMessage[]; nextCursor: string | null }>(
        'GET',
        `/rooms/${room}/messages${before ? `?before=${encodeURIComponent(before)}` : ''}`,
      ),
    send: (room: string, draft: SecureDraft) =>
      json<SecureMessage>('POST', `/rooms/${room}/messages`, draft),
    read: (room: string, ids: string[]) => json<void>('POST', `/rooms/${room}/read`, { ids }),
    remove: (room: string, id: string, scope: 'me' | 'everyone') =>
      json<void>('DELETE', `/rooms/${room}/messages/${id}?scope=${scope}`),
    async attachment(room: string, id: string) {
      const token = options.getAccessToken();
      const response = await (options.fetchImpl ?? fetch)(
        `${options.baseUrl.replace(/\/+$/, '')}/api/secure/rooms/${room}/messages/${id}/attachment`,
        { headers: { Authorization: token?.startsWith('Bearer ') ? token : `Bearer ${token}` } },
      );
      if (!response.ok) throw new Error('Could not download the encrypted attachment');
      return new Uint8Array(await response.arrayBuffer());
    },
    ticket: () => json<{ token: string; expiresAt: string }>('POST', '/tickets'),
    revoke: () => json<void>('DELETE', '/tickets'),
    pushKey: () => json<{ publicKey: string }>('GET', '/push'),
    nativePush: (token: string) => json<void>('POST', '/push/native', { token }),
    subscribe: (subscription: PushSubscriptionJSON) => json<void>('POST', '/push', subscription),
    unsubscribe: (endpoint: string) => json<void>('DELETE', '/push', { endpoint }),
    backgroundUrl: options.baseUrl.replace(/\/+$/, '') + '/api/secure/background',
  };
}
export type SecureApi = ReturnType<typeof createSecureApi>;
export const SecureContext = createContext<SecureApi | null>(null);
export function useSecureApi() {
  const api = useContext(SecureContext);
  if (!api) throw new Error('Secure API required');
  return api;
}
