import { buildPagingQuery, requestJson, type HttpClientOptions } from '../groups/http-client.ts';
import type { CallApi } from './types.ts';
export function createHttpCallApi(options: HttpClientOptions): CallApi {
  const call = (id: string) => `/api/calls/${encodeURIComponent(id)}`;
  return {
    preview: false,
    get: (id) => requestJson(options, 'GET', call(id)),
    start: (id, video, eventId) =>
      requestJson(options, 'POST', `/api/groups/${encodeURIComponent(id)}/calls`, {
        video,
        ...(eventId ? { eventId } : {}),
      }),
    token: (id) => requestJson(options, 'POST', `${call(id)}/token`),
    leave: (id) => requestJson(options, 'POST', `${call(id)}/leave`),
    end: (id) => requestJson(options, 'POST', `${call(id)}/end`),
    history: (id, cursor) =>
      requestJson(
        options,
        'GET',
        `/api/groups/${encodeURIComponent(id)}/calls${buildPagingQuery({ limit: 50, cursor })}`,
      ),
  };
}
