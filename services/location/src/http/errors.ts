import { AuthVerifyError } from '@kokom/auth-verify';
import { GrpcClientError } from '@kokom/grpc';
import { RulesError } from '@kokom/rules';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { ZodError } from 'zod';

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

const STATUS_BY_CODE: Record<ErrorCode, number> = {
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
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = details;
  }
}

export function identifyRequest(logger?: Logger): RequestHandler {
  return (request, response, next) => {
    const incoming = request.get('X-Request-Id');
    const requestId = incoming && incoming.length <= 128 ? incoming : randomUUID();
    response.locals.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);
    if (logger && process.env.NODE_ENV !== 'test') {
      const started = Date.now();
      response.once('finish', () => {
        logger.info({
          requestId,
          method: request.method,
          path: request.path,
          status: response.statusCode,
          durationMs: Date.now() - started,
          userId: response.locals.userId,
        });
      });
    }
    next();
  };
}

export const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  const requestId = (response.locals.requestId as string | undefined) ?? randomUUID();

  if (
    error instanceof AppError ||
    error instanceof AuthVerifyError ||
    error instanceof RulesError
  ) {
    const payload: { code: string; message: string; requestId: string; details?: unknown } = {
      code: error.code,
      message: error.message,
      requestId,
    };
    if (error instanceof AppError && error.details !== undefined) {
      payload.details = error.details;
    }
    response.status(error.status).json({ error: payload });
    return;
  }

  if (error instanceof GrpcClientError) {
    response.status(error.httpStatus).json({
      error: { code: error.code, message: error.message, requestId },
    });
    return;
  }

  if (error instanceof ZodError) {
    response.status(400).json({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed',
        details: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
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

  response.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'An internal error occurred',
      requestId,
    },
  });
};
