import { buildPagingQuery, requestJson, type HttpClientOptions } from '../groups/http-client.ts';
import type { ExpenseApi } from './types.ts';

export function createHttpExpenseApi(options: HttpClientOptions): ExpenseApi {
  const group = (id: string) => `/api/groups/${encodeURIComponent(id)}`;
  const expense = (id: string) => `/api/expenses/${encodeURIComponent(id)}`;
  return {
    list: (id, cursor) =>
      requestJson(
        options,
        'GET',
        `${group(id)}/expenses${buildPagingQuery({ limit: 50, cursor })}`,
      ),
    get: (id) => requestJson(options, 'GET', expense(id)),
    create: (id, input) => requestJson(options, 'POST', `${group(id)}/expenses`, input),
    update: (id, input) => requestJson(options, 'PATCH', expense(id), input),
    remove: (id) => requestJson(options, 'DELETE', expense(id)),
    balances: (id) => requestJson(options, 'GET', `${group(id)}/balances`),
    suggestions: (id) => requestJson(options, 'GET', `${group(id)}/balances/simplified`),
    settlements: (id, cursor) =>
      requestJson(
        options,
        'GET',
        `${group(id)}/settlements${buildPagingQuery({ limit: 50, cursor })}`,
      ),
    settle: (id, input, idempotencyKey) =>
      requestJson(
        { ...options, headers: { ...options.headers, 'Idempotency-Key': idempotencyKey } },
        'POST',
        `${group(id)}/settlements`,
        input,
      ),
  };
}
