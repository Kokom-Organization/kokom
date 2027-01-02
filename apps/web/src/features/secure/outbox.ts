import type { SecureApi } from './api.tsx';
import type { SecureDraft } from './types.ts';
import { entries, protect, read, remove, unprotect, write } from './vault.ts';

export type Queued = { roomId: string; draft: SecureDraft; createdAt: string; error?: string };
export async function queue(uid: string, roomId: string, draft: SecureDraft) {
  await write(`outbox:${uid}:${draft.clientId}`, {
    roomId,
    draft,
    createdAt: new Date().toISOString(),
  } satisfies Queued);
  window.dispatchEvent(new Event('kokom-outbox'));
}
export async function pending(uid: string) {
  return entries<Queued>(`outbox:${uid}:`);
}
export async function flush(uid: string, api: SecureApi) {
  if (!navigator.locks || !api.ownsSession(uid)) return;
  return navigator.locks.request(`kokom-outbox:${uid}`, async () => {
    for (const item of await pending(uid)) {
      if (!api.ownsSession(uid)) break;
      if (item.value.error) continue;
      try {
        await api.send(item.value.roomId, item.value.draft);
        await remove(item.key);
      } catch (error) {
        if (
          error &&
          typeof error === 'object' &&
          'status' in error &&
          [400, 403, 409, 422].includes(Number(error.status))
        ) {
          await write(item.key, {
            ...item.value,
            error:
              error instanceof Error
                ? error.message
                : 'Review this queued message before retrying.',
          });
        }
        break;
      }
    }
    window.dispatchEvent(new Event('kokom-outbox'));
  });
}
export async function enableBackground(uid: string, api: SecureApi) {
  if (!api.ownsSession(uid)) throw new Error('Your account changed. Reopen this conversation.');
  const stored = await unprotect(uid, 'ticket');
  const previous = stored ? (JSON.parse(stored) as { expiresAt: string }) : null;
  if (!previous || Date.parse(previous.expiresAt) < Date.now() + 60000) {
    const ticket = await api.ticket();
    if (!api.ownsSession(uid)) throw new Error('Your account changed. Reopen this conversation.');
    await protect(uid, 'ticket', JSON.stringify({ ...ticket, url: api.backgroundUrl }));
  }
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.register('/kokom-worker.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    await (
      registration as ServiceWorkerRegistration & {
        sync?: { register(tag: string): Promise<void> };
      }
    ).sync?.register(`kokom-sync:${uid}`);
    registration.active?.postMessage({ type: 'flush', uid });
  }
  (
    window as Window & { KokomAndroid?: { scheduleOutbox(uid: string): void } }
  ).KokomAndroid?.scheduleOutbox(uid);
}
export async function stopBackground(uid: string) {
  await remove(`ticket:${uid}`).catch(() => {});
  (window as Window & { KokomAndroid?: { cancelOutbox(): void } }).KokomAndroid?.cancelOutbox();
  const reg = await navigator.serviceWorker?.getRegistration('/').catch(() => undefined);
  const sub = await reg?.pushManager?.getSubscription().catch(() => null);
  await sub?.unsubscribe().catch(() => {});
  // Queued ciphertext is retained for this account and will require a new ticket to upload.
}
export async function retryQueued(key: string) {
  const item = await read<Queued>(key);
  if (item) {
    delete item.error;
    await write(key, item);
  }
}
