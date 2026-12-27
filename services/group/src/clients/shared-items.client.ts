import { AppError } from '../adapters/common.ts';
import type { SharedItem } from '../services/chat.service.ts';

export function createSharedItemResolver(options: {
  expenseUrl: string;
  eventUrl: string;
  fetchImpl?: typeof fetch;
}) {
  return async (
    kind: 'EXPENSE' | 'EVENT',
    id: string,
    groupId: string,
    authorization: string,
  ): Promise<SharedItem> => {
    const base = kind === 'EXPENSE' ? options.expenseUrl : options.eventUrl;
    const path = kind === 'EXPENSE' ? 'expenses' : 'events';
    let response: Response;
    try {
      response = await (options.fetchImpl ?? fetch)(
        `${base.replace(/\/+$/, '')}/api/${path}/${encodeURIComponent(id)}`,
        {
          headers: { Authorization: authorization, Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
          redirect: 'error',
        },
      );
    } catch {
      throw new AppError('INTERNAL', 'Could not load this shared item. Try again.');
    }
    if (!response.ok)
      throw new AppError(
        response.status >= 500 ? 'INTERNAL' : 'NOT_FOUND',
        'Shared item is unavailable',
      );
    const item = (await response.json()) as Record<string, unknown>;
    if (item.id !== id || item.groupId !== groupId)
      throw new AppError('NOT_FOUND', 'Shared item not found in this group');
    if (kind === 'EXPENSE') {
      if (typeof item.description !== 'string' || !Number.isSafeInteger(item.totalCents))
        throw new AppError('INTERNAL', 'Invalid expense response');
      return { id, title: item.description, totalCents: item.totalCents as number };
    }
    if (typeof item.title !== 'string' || typeof item.startsAt !== 'string')
      throw new AppError('INTERNAL', 'Invalid event response');
    return { id, title: item.title, startsAt: item.startsAt };
  };
}
