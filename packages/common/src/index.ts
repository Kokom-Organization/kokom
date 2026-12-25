import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import pino from 'pino';
import { ZodError } from 'zod';

const statuses = {
  VALIDATION_FAILED: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RULE_VIOLATION: 422,
  FEATURE_DISABLED: 403,
  RATE_LIMITED: 429,
  INTERNAL: 500,
} as const;
export type ErrorCode = keyof typeof statuses;
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = statuses[code];
  }
}
export function createLogger(service: string, level = 'info') {
  return pino({
    level,
    base: { service },
    redact: {
      paths: [
        'authorization',
        'token',
        'password',
        'secret',
        '*.authorization',
        '*.token',
        '*.password',
        '*.secret',
      ],
      remove: true,
    },
  });
}
export function identifyRequest(logger: ReturnType<typeof createLogger>): RequestHandler {
  return (request, response, next) => {
    const supplied = request.get('x-request-id');
    const requestId = supplied && /^[a-zA-Z0-9_-]{1,80}$/.test(supplied) ? supplied : randomUUID();
    response.locals.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);
    const started = performance.now();
    response.once('finish', () =>
      logger.info(
        {
          requestId,
          method: request.method,
          path: request.path,
          status: response.statusCode,
          durationMs: Math.round(performance.now() - started),
        },
        'http_request',
      ),
    );
    next();
  };
}
export function errorHandler(logger: ReturnType<typeof createLogger>): ErrorRequestHandler {
  return (error: unknown, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    const code =
      error &&
      typeof error === 'object' &&
      'code' in error &&
      typeof error.code === 'string' &&
      Object.hasOwn(statuses, error.code)
        ? (error.code as ErrorCode)
        : undefined;
    const malformed =
      error instanceof ZodError ||
      (error instanceof Error &&
        'type' in error &&
        ['entity.parse.failed', 'entity.too.large'].includes(String(error.type)));
    if (!code && !malformed)
      logger.error(
        {
          requestId: response.locals.requestId,
          errorType: error instanceof Error ? error.name : 'Unknown',
        },
        'request_failed',
      );
    response.status(code ? statuses[code] : malformed ? 400 : 500).json({
      error: {
        code: code ?? (malformed ? 'VALIDATION_FAILED' : 'INTERNAL'),
        message:
          code && error instanceof Error
            ? error.message
            : malformed
              ? 'Request validation failed'
              : 'An internal error occurred',
        requestId: response.locals.requestId,
      },
    });
  };
}
export type Pagination = { limit: number; cursor?: string };
export function parsePagination(query: Record<string, unknown>): Pagination {
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new AppError('VALIDATION_FAILED', 'limit must be 1 to 100');
  if (
    query.cursor !== undefined &&
    (typeof query.cursor !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(query.cursor))
  )
    throw new AppError('VALIDATION_FAILED', 'Invalid cursor');
  return { limit, ...(query.cursor ? { cursor: String(query.cursor) } : {}) };
}
export function buildPage<T extends { id: string }>(rows: T[], limit: number) {
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
  };
}
