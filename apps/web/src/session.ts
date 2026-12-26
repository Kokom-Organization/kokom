export type Tokens = { accessToken: string | null; refreshToken: string | null };
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>;
const KEY = 'kokom.session';

/** One refresh at a time; account changes invalidate in-flight refreshes. */
export function createSession(baseUrl: string, storage: Storage, fetchImpl: typeof fetch = fetch) {
  let tokens: Tokens = { accessToken: null, refreshToken: null };
  try {
    const stored = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (typeof stored?.accessToken === 'string' && typeof stored?.refreshToken === 'string')
      tokens = stored;
  } catch {
    /* Signed out when storage is unavailable. */
  }
  let generation = 0;
  let accountVersion = 0;
  let refreshing: Promise<boolean> | null = null;
  const listeners = new Set<() => void>();
  function commit(next: Tokens, fromRefresh = false) {
    if (!fromRefresh) accountVersion++;
    generation++;
    tokens = next;
    try {
      if (next.accessToken && next.refreshToken) storage.setItem(KEY, JSON.stringify(next));
      else storage.removeItem(KEY);
    } catch {
      /* Memory-only sessions still work. */
    }
    listeners.forEach((fn) => fn());
  }
  async function refresh() {
    if (refreshing) return refreshing;
    const epoch = generation,
      refreshToken = tokens.refreshToken;
    if (!refreshToken) return false;
    refreshing = (async () => {
      const response = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (epoch !== generation) return false;
      if (!response.ok) {
        if ([400, 401, 403].includes(response.status))
          commit({ accessToken: null, refreshToken: null });
        return false;
      }
      const result = (await response.json()) as Tokens;
      if (epoch !== generation) return false;
      if (typeof result.accessToken !== 'string' || typeof result.refreshToken !== 'string')
        return false;
      commit({ accessToken: result.accessToken, refreshToken: result.refreshToken }, true);
      return true;
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }
  const authenticatedFetch: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (/^\/api\/auth\/(login|signup|refresh)$/.test(path)) return fetchImpl(input, init);
    const token = tokens.accessToken,
      account = accountVersion;
    const first = await fetchImpl(input, init);
    if (first.status !== 401 || !token || !tokens.refreshToken) return first;
    if (account !== accountVersion) return first;
    if (tokens.accessToken === token && !(await refresh())) return first;
    // Only retry when refresh kept the same user; a logout/new login must not replay old writes.
    if (!tokens.accessToken || account !== accountVersion) return first;
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${tokens.accessToken}`);
    return fetchImpl(input, {
      ...init,
      headers,
      ...(path === '/api/auth/logout'
        ? { body: JSON.stringify({ refreshToken: tokens.refreshToken }) }
        : {}),
    });
  };
  return {
    getSnapshot: () => tokens,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    set: (next: Tokens) => commit(next),
    fetch: authenticatedFetch,
  };
}
