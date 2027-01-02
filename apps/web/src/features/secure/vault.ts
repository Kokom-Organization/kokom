// IndexedDB persists non-exportable device keys; private material is AES-GCM wrapped.
let database: Promise<IDBDatabase> | undefined;
function db() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('kokom-secure', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return database;
}
export async function read<T>(key: string): Promise<T | undefined> {
  const tx = (await db()).transaction('records');
  return new Promise((resolve, reject) => {
    const req = tx.objectStore('records').get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function write(key: string, value: unknown) {
  const tx = (await db()).transaction('records', 'readwrite');
  tx.objectStore('records').put(value, key);
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}
export async function remove(key: string) {
  const tx = (await db()).transaction('records', 'readwrite');
  tx.objectStore('records').delete(key);
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
export async function entries<T>(prefix: string): Promise<Array<{ key: string; value: T }>> {
  const tx = (await db()).transaction('records');
  return new Promise((resolve, reject) => {
    const result: Array<{ key: string; value: T }> = [];
    const req = tx.objectStore('records').openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return resolve(result);
      if (String(cursor.key).startsWith(prefix))
        result.push({ key: String(cursor.key), value: cursor.value });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}
async function device(uid: string) {
  let key = await read<CryptoKey>(`device:${uid}`);
  if (!key) {
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    await write(`device:${uid}`, key);
  }
  return key;
}
export async function protect(uid: string, label: string, value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`${uid}:${label}`) },
    await device(uid),
    new TextEncoder().encode(value),
  );
  await write(`${label}:${uid}`, { iv, bytes });
}
export async function unprotect(uid: string, label: string) {
  const stored = await read<{ iv: Uint8Array; bytes: ArrayBuffer }>(`${label}:${uid}`);
  if (!stored) return undefined;
  const value = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(stored.iv),
      additionalData: new TextEncoder().encode(`${uid}:${label}`),
    },
    await device(uid),
    stored.bytes,
  );
  return new TextDecoder().decode(value);
}
