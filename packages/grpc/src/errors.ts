import * as grpc from '@grpc/grpc-js';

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

export type MappedError = {
  httpStatus: number;
  code: ErrorCode;
  message: string;
  grpcStatus: number;
};

/**
 * Shared contract error mapping from Kokom spec section 7 and section 8.
 */
const GRPC_TO_APP_ERROR: Record<number, { httpStatus: number; code: ErrorCode }> = {
  [grpc.status.INVALID_ARGUMENT]: { httpStatus: 400, code: 'VALIDATION_FAILED' },
  [grpc.status.UNAUTHENTICATED]: { httpStatus: 401, code: 'UNAUTHORIZED' },
  [grpc.status.PERMISSION_DENIED]: { httpStatus: 403, code: 'FORBIDDEN' },
  [grpc.status.NOT_FOUND]: { httpStatus: 404, code: 'NOT_FOUND' },
  [grpc.status.ALREADY_EXISTS]: { httpStatus: 409, code: 'CONFLICT' },
  [grpc.status.FAILED_PRECONDITION]: { httpStatus: 422, code: 'RULE_VIOLATION' },
};

const APP_CODE_TO_GRPC: Record<ErrorCode, number> = {
  VALIDATION_FAILED: grpc.status.INVALID_ARGUMENT,
  UNAUTHORIZED: grpc.status.UNAUTHENTICATED,
  FORBIDDEN: grpc.status.PERMISSION_DENIED,
  FEATURE_DISABLED: grpc.status.PERMISSION_DENIED,
  NOT_FOUND: grpc.status.NOT_FOUND,
  CONFLICT: grpc.status.ALREADY_EXISTS,
  RULE_VIOLATION: grpc.status.FAILED_PRECONDITION,
  RATE_LIMITED: grpc.status.RESOURCE_EXHAUSTED,
  INTERNAL: grpc.status.INTERNAL,
};

export class GrpcClientError extends Error {
  readonly httpStatus: number;
  readonly code: ErrorCode;
  readonly grpcStatus: number;

  constructor(mapped: MappedError) {
    super(mapped.message);
    this.name = 'GrpcClientError';
    this.httpStatus = mapped.httpStatus;
    this.code = mapped.code;
    this.grpcStatus = mapped.grpcStatus;
  }
}

export function mapGrpcError(error: Partial<grpc.ServiceError>): MappedError {
  const grpcStatus = typeof error.code === 'number' ? error.code : grpc.status.INTERNAL;
  const entry = GRPC_TO_APP_ERROR[grpcStatus] ?? { httpStatus: 500, code: 'INTERNAL' };
  const message =
    typeof error.details === 'string' && error.details.trim().length > 0
      ? error.details
      : typeof error.message === 'string' && error.message.trim().length > 0
        ? error.message
        : 'Internal gRPC error';

  return {
    httpStatus: entry.httpStatus,
    code: entry.code,
    message,
    grpcStatus,
  };
}

export function toGrpcStatusError(error: unknown): grpc.ServiceError {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string' &&
    (error as { code: string }).code in APP_CODE_TO_GRPC
  ) {
    const appError = error as { code: ErrorCode; message?: unknown };
    return {
      name: 'ServiceError',
      code: APP_CODE_TO_GRPC[appError.code],
      details:
        typeof appError.message === 'string' && appError.message.trim().length > 0
          ? appError.message
          : appError.code,
      message:
        typeof appError.message === 'string' && appError.message.trim().length > 0
          ? appError.message
          : appError.code,
      metadata: new grpc.Metadata(),
    };
  }

  return {
    name: 'ServiceError',
    code: grpc.status.INTERNAL,
    details: 'Internal server error',
    message: 'Internal server error',
    metadata: new grpc.Metadata(),
  };
}
