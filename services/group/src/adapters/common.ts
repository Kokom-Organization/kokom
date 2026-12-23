// Local adapter matching the @kokom/common contract (Kokom v0.3 sections 4, 8, 11).
// Replace with `import { ... } from '@kokom/common'` once M3 merges @kokom/common.
import { AuthVerifyError, type AuthenticatedUser } from '@kokom/auth-verify';
import { RulesError } from '@kokom/rules';
import { Router, type ErrorRequestHandler, type RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { ZodError } from 'zod';

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RULE_VIOLATION'
  | 'FEATURE_DISABLED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RULE_VIOLATION: 422,
  FEATURE_DISABLED: 403,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = ERROR_HTTP_STATUS[code];
    this.details = details;
  }
}

export type Logger = pino.Logger;

export function createLogger(serviceName: string, level: string): Logger {
  return pino({
    level,
    base: { service: serviceName },
    redact: {
      paths: [
        'req.headers.authorization',
        'authorization',
        'password',
        'token',
        'privateKey',
        '*.authorization',
        '*.password',
        '*.token',
      ],
      remove: true,
    },
  });
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createRequestIdMiddleware(logger: Logger): RequestHandler {
  return (request, response, next) => {
    const incoming = request.get('x-request-id');
    const requestId = incoming && uuidPattern.test(incoming) ? incoming : randomUUID();
    response.locals.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);
    const started = Date.now();
    response.once('finish', () => {
      logger.info(
        {
          requestId,
          userId: response.locals.userId ?? response.locals.user?.id,
          method: request.method,
          path: request.path,
          status: response.statusCode,
          durationMs: Date.now() - started,
        },
        'http_request',
      );
    });
    next();
  };
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    const requestId = String(response.locals.requestId ?? '');

    if (error instanceof AppError) {
      response.status(error.httpStatus).json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
          requestId,
        },
      });
      return;
    }

    if (error instanceof AuthVerifyError || error instanceof RulesError) {
      response.status(error.status).json({
        error: {
          code: error.code,
          message: error.message,
          requestId,
        },
      });
      return;
    }

    if (error instanceof ZodError) {
      response.status(400).json({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Request validation failed',
          details: {
            issues: error.issues.map((issue) => ({
              path: issue.path.join('.'),
              message: issue.message,
            })),
          },
          requestId,
        },
      });
      return;
    }

    const parserError = error instanceof Error && 'type' in error ? error.type : undefined;
    if (parserError === 'entity.parse.failed' || parserError === 'entity.too.large') {
      response.status(400).json({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Request body is invalid or too large',
          requestId,
        },
      });
      return;
    }

    logger.error(
      {
        requestId,
        errorName: error instanceof Error ? error.name : typeof error,
      },
      'unhandled_error',
    );
    response.status(500).json({
      error: {
        code: 'INTERNAL',
        message: 'An internal error occurred',
        requestId,
      },
    });
  };
}

export type PaginationInput = {
  limit: number;
  cursor?: string;
};

export function parsePagination(query: Record<string, unknown>): PaginationInput {
  const limitRaw = query.limit;
  const limit = limitRaw === undefined ? 20 : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new AppError('VALIDATION_FAILED', 'limit must be an integer between 1 and 100');
  }
  const cursorRaw = query.cursor;
  if (cursorRaw === undefined) return { limit };
  if (typeof cursorRaw !== 'string' || !uuidPattern.test(cursorRaw)) {
    throw new AppError('VALIDATION_FAILED', 'cursor must be a UUID');
  }
  return { limit, cursor: cursorRaw };
}

export function buildPage<T extends { id: string }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? items[items.length - 1].id : null;
  return { items, nextCursor };
}

export function healthRouter(serviceName: string) {
  const router = Router();
  router.get('/health', (_request, response) => {
    response.json({ status: 'ok', service: serviceName });
  });
  return router;
}
