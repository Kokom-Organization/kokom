/* Only ciphertext and a limited, expiring outbox authorization leave this worker. */
const isWorker =
  typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope;
function database() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('kokom-secure', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('records');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function get(db, key) {
  return new Promise((resolve, reject) => {
    const r = db.transaction('records').objectStore('records').get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function put(db, key, value, deleting = false) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    if (deleting) tx.objectStore('records').delete(key);
    else tx.objectStore('records').put(value, key);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
}
async function queued(db, uid) {
  return new Promise((resolve, reject) => {
    const items = [];
    const r = db.transaction('records').objectStore('records').openCursor();
    r.onsuccess = () => {
      const c = r.result;
      if (!c) return resolve(items);
      if (String(c.key).startsWith(`outbox:${uid}:`)) items.push({ key: c.key, value: c.value });
      c.continue();
    };
    r.onerror = () => reject(r.error);
  });
}
async function deliver(uid) {
  if (!/^[a-f0-9-]{36}$/i.test(uid)) return;
  const db = await database();
  const wrapped = await get(db, `ticket:${uid}`),
    device = await get(db, `device:${uid}`);
  if (!wrapped || !device) return;
  const ticket = JSON.parse(
    new TextDecoder().decode(
      await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: new Uint8Array(wrapped.iv),
          additionalData: new TextEncoder().encode(`${uid}:ticket`),
        },
        device,
        wrapped.bytes,
      ),
    ),
  );
  const url = new URL(ticket.url, location.origin);
  if (
    url.pathname !== '/api/secure/background' ||
    (!['https:'].includes(url.protocol) && !['localhost', '127.0.0.1'].includes(url.hostname))
  )
    return;
  if (Date.parse(ticket.expiresAt) <= Date.now()) return;
  await navigator.locks.request(`kokom-outbox:${uid}`, async () => {
    for (const item of await queued(db, uid)) {
      if (item.value.error) continue;
      // Recheck logout before each upload.
      if (!(await get(db, `ticket:${uid}`))) break;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Kokom-Outbox': ticket.token },
        body: JSON.stringify({ roomId: item.value.roomId, message: item.value.draft }),
      });
      if (response.ok) await put(db, item.key, null, true);
      else if ([400, 403, 409, 422].includes(response.status)) {
        item.value.error =
          'Members, keys, or permissions changed. Open this chat to review your queued message.';
        await put(db, item.key, item.value);
      } else throw new Error('Delivery will retry when the connection is available.');
    }
  });
  db.close();
}
if (isWorker) {
  self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
  self.addEventListener('sync', (event) => {
    if (event.tag.startsWith('kokom-sync:')) event.waitUntil(deliver(event.tag.slice(11)));
  });
  self.addEventListener('message', (event) => {
    if (event.data?.type === 'flush') event.waitUntil(deliver(event.data.uid));
  });
  self.addEventListener('push', (event) => {
    event.waitUntil(
      (async () => {
        let data = {};
        try {
          data = event.data?.json() ?? {};
        } catch {}
        const url =
          typeof data.url === 'string' && /^\/secure\/[a-f0-9-]{36}$/i.test(data.url)
            ? data.url
            : '/notifications';
        await self.registration.showNotification('Kokom', {
          body: 'You have a new update. Open Kokom to view it.',
          tag: 'kokom-update',
          data: { url },
          icon: '/kokom-icon.svg',
        });
      })(),
    );
  });
  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
      (async () => {
        const url = new URL(event.notification.data?.url ?? '/notifications', self.location.origin);
        if (url.origin !== self.location.origin) return;
        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const client = windows[0];
        if (client) {
          await client.navigate(url.href);
          await client.focus();
        } else await self.clients.openWindow(url.href);
      })(),
    );
  });
} else {
  const uid = new URLSearchParams(location.search).get('uid');
  deliver(uid)
    .then(() => window.KokomOutbox?.finish(true))
    .catch(() => window.KokomOutbox?.finish(false));
}
