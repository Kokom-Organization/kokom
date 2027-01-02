import { randomUUID } from 'node:crypto';
export { isAvatarImage, MAX_AVATAR_LENGTH } from './avatar.ts';
import { Router, type ErrorRequestHandler, type RequestHandler } from 'express';
import pino from 'pino';
import type { DestinationStream } from 'pino';
import { ZodError, type ZodTypeAny, type infer as Infer } from 'zod';

export type Logger = pino.Logger;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  readonly status: number;
  readonly details?: Record<string, unknown>;
  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = statuses[code];
    this.status = this.httpStatus;
    this.details = details;
  }
}
export function createLogger(service: string, level = 'info', destination?: DestinationStream) {
  return pino(
    {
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
          'accessToken',
          'refreshToken',
          'privateKey',
          'apiSecret',
          '*.accessToken',
          '*.refreshToken',
          '*.privateKey',
          '*.apiSecret',
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body.password',
        ],
        remove: true,
      },
    },
    destination,
  );
}
export function identifyRequest(logger: ReturnType<typeof createLogger>): RequestHandler {
  return (request, response, next) => {
    const supplied = request.get('x-request-id');
    const requestId = supplied && UUID_PATTERN.test(supplied) ? supplied : randomUUID();
    response.locals.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);
    const started = performance.now();
    response.once('finish', () =>
      logger.info(
        {
          requestId,
          userId: response.locals.userId ?? response.locals.actor?.id ?? response.locals.user?.id,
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
        ...(error instanceof AppError && error.details ? { details: error.details } : {}),
      },
    });
  };
}
export type Pagination = { limit: number; cursor?: string };
export type PaginationInput = Pagination;
export function parsePagination(query: Record<string, unknown>): Pagination {
  if (
    query.limit !== undefined &&
    typeof query.limit !== 'string' &&
    typeof query.limit !== 'number'
  )
    throw new AppError('VALIDATION_FAILED', 'limit must be a single integer');
  const limit = query.limit === undefined ? 20 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new AppError('VALIDATION_FAILED', 'limit must be 1 to 100');
  if (
    query.cursor !== undefined &&
    (typeof query.cursor !== 'string' || !UUID_PATTERN.test(query.cursor))
  )
    throw new AppError('VALIDATION_FAILED', 'Invalid cursor');
  return { limit, ...(query.cursor ? { cursor: String(query.cursor) } : {}) };
}

export const createRequestIdMiddleware = identifyRequest;
export const createErrorHandler = errorHandler;

export function healthRouter(service: string) {
  const router = Router();
  router.get('/health', (_request, response) => response.json({ status: 'ok', service }));
  return router;
}

/** Report field names only: environment values can contain credentials. */
export function loadEnv<T extends ZodTypeAny>(
  schema: T,
  env: NodeJS.ProcessEnv = process.env,
  service = 'service',
): Infer<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const fields = [
      ...new Set(result.error.issues.map((issue) => issue.path.join('.') || 'environment')),
    ];
    throw new Error(`Invalid ${service} configuration: ${fields.join(', ')}`);
  }
  return result.data;
}
export function buildPage<T extends { id: string }>(rows: T[], limit: number) {
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? rows[limit - 1]!.id : null,
  };
}
