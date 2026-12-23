import { requestJson, type HttpClientOptions } from '../groups/http-client.ts';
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
  let activeShare: ShareWindow | null = null;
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
    async getMyShare() {
      if (activeShare && new Date(activeShare.expiresAt).getTime() <= Date.now()) {
        activeShare = null;
      }
      return activeShare;
    },
    async startSharing(groupId, durationMinutes) {
      const result = await call<ShareWindow>(
        'POST',
        `/api/groups/${encodeURIComponent(groupId)}/location/share`,
        { durationMinutes },
      );
      activeShare = result;
      return result;
    },
    async stopSharing(groupId) {
      await call<void>('DELETE', `/api/groups/${encodeURIComponent(groupId)}/location/share`);
      activeShare = null;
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
