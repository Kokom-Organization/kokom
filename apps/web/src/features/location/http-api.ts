import { decodeJwtUser, requestJson, type HttpClientOptions } from '../groups/http-client.ts';
import { GroupApiError } from '../groups/types.ts';
import { LocationApiError } from './types.ts';
import type {
  CreatePinInput,
  LocationApi,
  MemberPosition,
  PageResult,
  Pin,
  ShareWindow,
} from './types.ts';

function rethrowAsLocationError(error: unknown): never {
  if (error instanceof GroupApiError) {
    throw new LocationApiError(error.code, error.status, error.message);
  }
  throw error;
}

/**
 * Real gateway/service HTTP client for location-service (port 4002 or gateway 8080).
 * Drop-in replacement for createFakeLocationApi() when VITE_API_MODE=real.
 */
export function createHttpLocationApi(options: HttpClientOptions): LocationApi {
  const shares = new Map<string, ShareWindow>();
  const keyFor = (groupId: string) =>
    `kokom:location:${decodeJwtUser(options.getAccessToken())?.id ?? 'anonymous'}:${groupId}`;
  function readShare(groupId: string): ShareWindow | null {
    const key = keyFor(groupId);
    let value = shares.get(key);
    try {
      value ??= JSON.parse(sessionStorage.getItem(key) || 'null') as ShareWindow | undefined;
    } catch {
      /* Storage can be unavailable. */
    }
    if (
      value &&
      Number.isFinite(Date.parse(value.expiresAt)) &&
      Date.parse(value.expiresAt) > Date.now()
    )
      return value;
    shares.delete(key);
    try {
      sessionStorage.removeItem(key);
    } catch {
      /* Optional session persistence. */
    }
    return null;
  }
  function writeShare(groupId: string, value: ShareWindow | null) {
    const key = keyFor(groupId);
    if (value) shares.set(key, value);
    else shares.delete(key);
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch {
      /* Optional session persistence. */
    }
  }
  let featureLocation = true;

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    try {
      return await requestJson<T>(options, method, path, body);
    } catch (error) {
      rethrowAsLocationError(error);
    }
  }

  return {
    getFeatureLocation() {
      return featureLocation;
    },
    setFeatureLocation(enabled) {
      featureLocation = enabled;
    },
    async getMyShare(groupId) {
      return readShare(groupId);
    },
    async startSharing(groupId, durationMinutes) {
      const result = await call<ShareWindow>(
        'POST',
        `/api/groups/${encodeURIComponent(groupId)}/location/share`,
        { durationMinutes },
      );
      writeShare(groupId, result);
      if (typeof window !== 'undefined') {
        (
          window as Window & {
            KokomAndroid?: { startLocation(group: string, token: string, until: number): void };
          }
        ).KokomAndroid?.startLocation(
          groupId,
          options.getAccessToken()?.replace(/^Bearer /, '') ?? '',
          Date.parse(result.expiresAt),
        );
      }
      return result;
    },
    async stopSharing(groupId) {
      await call<void>('DELETE', `/api/groups/${encodeURIComponent(groupId)}/location/share`);
      writeShare(groupId, null);
      if (typeof window !== 'undefined')
        (
          window as Window & { KokomAndroid?: { stopLocation(): void } }
        ).KokomAndroid?.stopLocation();
    },
    updatePosition(groupId, coords) {
      return call<void>('PUT', `/api/groups/${encodeURIComponent(groupId)}/location`, coords);
    },
    listPositions(groupId) {
      return call<PageResult<MemberPosition>>(
        'GET',
        `/api/groups/${encodeURIComponent(groupId)}/location?limit=50`,
      );
    },
    createPin(groupId, input: CreatePinInput) {
      return call<Pin>('POST', `/api/groups/${encodeURIComponent(groupId)}/pins`, input);
    },
    listPins(groupId) {
      return call<PageResult<Pin>>(
        'GET',
        `/api/groups/${encodeURIComponent(groupId)}/pins?limit=50`,
      );
    },
    deletePin(pinId) {
      return call<void>('DELETE', `/api/pins/${encodeURIComponent(pinId)}`);
    },
  };
}
