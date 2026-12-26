import { GroupApiError, type ApiErrorPayload, type ErrorCode } from './types.ts';

export type HttpClientOptions = {
  baseUrl: string;
  getAccessToken: () => string | null;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
};

function isErrorPayload(value: unknown): value is { error: ApiErrorPayload } {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const err = (value as { error?: unknown }).error;
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    'message' in err &&
    typeof (err as { code?: unknown }).code === 'string' &&
    typeof (err as { message?: unknown }).message === 'string'
  );
}

/**
 * Shared gateway HTTP helper:
 * - Attaches Authorization: Bearer {token}
 * - Sends JSON bodies in camelCase
 * - Parses standard Kokom error envelopes into GroupApiError
 */
export async function requestJson<T>(
  options: HttpClientOptions,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const fetchFn = options.fetchImpl ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, '');
  const url = `${base}${path}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };
  const token = options.getAccessToken();
  if (token) {
    headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetchFn(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    throw new GroupApiError(0, {
      code: 'INTERNAL',
      message: error instanceof Error ? error.message : 'Network request failed',
      requestId: 'network-error',
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : undefined;
  } catch {
    parsed = undefined;
  }

  if (!response.ok) {
    if (isErrorPayload(parsed)) {
      throw new GroupApiError(response.status, parsed.error);
    }
    const fallbackCode: ErrorCode =
      response.status === 401
        ? 'UNAUTHORIZED'
        : response.status === 403
          ? 'FORBIDDEN'
          : response.status === 404
            ? 'NOT_FOUND'
            : response.status === 409
              ? 'CONFLICT'
              : response.status === 422
                ? 'RULE_VIOLATION'
                : response.status === 429
                  ? 'RATE_LIMITED'
                  : 'INTERNAL';
    throw new GroupApiError(response.status, {
      code: fallbackCode,
      message: `Request failed with HTTP ${response.status}`,
      requestId: response.headers.get('x-request-id') ?? 'unknown',
    });
  }

  return parsed as T;
}

export function buildPagingQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export function decodeJwtUser(token: string | null): {
  id: string;
  role: 'USER' | 'ADMIN';
  region: string;
  organization: string;
} | null {
  if (!token) return null;
  const raw = token.startsWith('Bearer ') ? token.slice(7) : token;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  try {
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), '='));
    const payload = JSON.parse(json) as {
      sub?: unknown;
      role?: unknown;
      region?: unknown;
      org?: unknown;
    };
    if (typeof payload.sub !== 'string') return null;
    return {
      id: payload.sub,
      role: payload.role === 'ADMIN' ? 'ADMIN' : 'USER',
      region: typeof payload.region === 'string' ? payload.region : 'GLOBAL',
      organization: typeof payload.org === 'string' ? payload.org : '',
    };
  } catch {
    return null;
  }
}
