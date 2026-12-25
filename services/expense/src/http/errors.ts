import type { ErrorRequestHandler, RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';

export class ValidationError extends Error {}

export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const identifyRequest: RequestHandler = (request, response, next) => {
  const incoming = request.get('x-request-id');
  const requestId =
    incoming && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(incoming)
      ? incoming
      : randomUUID();
  response.locals.requestId = requestId;
  response.setHeader('X-Request-Id', requestId);
  if (process.env.NODE_ENV !== 'test') {
    const started = Date.now();
    response.once('finish', () =>
      console.log(
        JSON.stringify({
          level: 'info',
          service: 'expense',
          requestId,
          method: request.method,
          path: request.path,
          status: response.statusCode,
          durationMs: Date.now() - started,
        }),
      ),
    );
  }
  next();
};

export const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    response.status(error.status).json({
      error: { code: error.code, message: error.message, requestId: response.locals.requestId },
    });
    return;
  }
  const parserError = error instanceof Error && 'type' in error ? error.type : undefined;
  const invalid =
    error instanceof ValidationError ||
    parserError === 'entity.parse.failed' ||
    parserError === 'entity.too.large';
  if (!invalid)
    console.error(
      JSON.stringify({
        level: 'error',
        service: 'expense',
        event: 'request_failed',
        requestId: response.locals.requestId,
        errorType: error instanceof Error ? error.name : 'Unknown',
      }),
    );
  response.status(invalid ? 400 : 500).json({
    error: {
      code: invalid ? 'VALIDATION_FAILED' : 'INTERNAL',
      message:
        error instanceof ValidationError
          ? error.message
          : invalid
            ? 'Request body is invalid or too large'
            : 'An internal error occurred',
      requestId: response.locals.requestId,
    },
  });
};
