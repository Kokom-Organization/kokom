import * as grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { readFileSync } from 'node:fs';
import { GrpcClientError, mapGrpcError } from './errors.ts';

export const DEFAULT_GRPC_DEADLINE_MS = 2000;

export type ProtoLoadOptions = {
  protoPath: string;
  keepCase?: boolean;
};

export type GrpcClientFactoryOptions = {
  address: string;
  protoPath: string;
  packageName: string;
  serviceName: string;
  tlsEnabled?: boolean;
  caFile?: string;
  keyFile?: string;
  certFile?: string;
  deadlineMs?: number;
};

export type CallMetadata = {
  authorization?: string;
  requestId?: string;
};

type DynamicServiceConstructor = new (
  address: string,
  credentials: grpc.ChannelCredentials,
) => grpc.Client & Record<string, (...args: unknown[]) => void>;

export function loadProtoPackage(options: ProtoLoadOptions): grpc.GrpcObject {
  const definition = loadSync(options.protoPath, {
    keepCase: options.keepCase ?? false,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
    arrays: true,
  });
  return grpc.loadPackageDefinition(definition);
}

function resolveServiceConstructor(
  root: grpc.GrpcObject,
  packageName: string,
  serviceName: string,
): DynamicServiceConstructor {
  let cursor: unknown = root;
  for (const segment of packageName.split('.')) {
    if (typeof cursor !== 'object' || cursor === null || !(segment in cursor)) {
      throw new Error(`Proto package "${packageName}" not found`);
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  if (typeof cursor !== 'object' || cursor === null || !(serviceName in cursor)) {
    throw new Error(`Proto service "${serviceName}" not found in "${packageName}"`);
  }
  const ctor = (cursor as Record<string, unknown>)[serviceName];
  if (typeof ctor !== 'function') {
    throw new Error(`"${packageName}.${serviceName}" is not a gRPC service constructor`);
  }
  return ctor as DynamicServiceConstructor;
}

export function createClientCredentials(
  tlsEnabled?: boolean,
  caFile?: string,
  keyFile?: string,
  certFile?: string,
) {
  if (!tlsEnabled) {
    return grpc.credentials.createInsecure();
  }
  const rootCerts = caFile ? readFileSync(caFile) : undefined;
  return grpc.credentials.createSsl(
    rootCerts,
    keyFile ? readFileSync(keyFile) : undefined,
    certFile ? readFileSync(certFile) : undefined,
  );
}

export function buildCallMetadata(input: CallMetadata = {}): grpc.Metadata {
  const metadata = new grpc.Metadata();
  if (input.authorization) {
    metadata.set('authorization', input.authorization);
  }
  if (input.requestId) {
    metadata.set('x-request-id', input.requestId);
  }
  return metadata;
}

/**
 * Creates a typed gRPC client wrapper with default 2-second deadlines,
 * bearer-token forwarding, request-id propagation, and contract error mapping.
 */
export function createGrpcClient(options: GrpcClientFactoryOptions) {
  const pkg = loadProtoPackage({ protoPath: options.protoPath });
  const ServiceConstructor = resolveServiceConstructor(
    pkg,
    options.packageName,
    options.serviceName,
  );
  const credentials = createClientCredentials(
    options.tlsEnabled,
    options.caFile,
    options.keyFile,
    options.certFile,
  );
  const rawClient = new ServiceConstructor(options.address, credentials);
  const defaultDeadlineMs = options.deadlineMs ?? DEFAULT_GRPC_DEADLINE_MS;

  function invoke<TRequest extends object, TResponse>(
    method: string,
    request: TRequest,
    meta: CallMetadata = {},
    deadlineMs: number = defaultDeadlineMs,
  ): Promise<TResponse> {
    const fn = rawClient[method];
    if (typeof fn !== 'function') {
      return Promise.reject(
        new Error(`gRPC method "${method}" not found on ${options.serviceName}`),
      );
    }
    const metadata = buildCallMetadata(meta);
    const callOptions: grpc.CallOptions = {
      deadline: new Date(Date.now() + deadlineMs),
    };
    return new Promise<TResponse>((resolve, reject) => {
      fn.call(
        rawClient,
        request,
        metadata,
        callOptions,
        (error: grpc.ServiceError | null, response: TResponse) => {
          if (error) {
            reject(new GrpcClientError(mapGrpcError(error)));
            return;
          }
          resolve(response);
        },
      );
    });
  }

  return {
    raw: rawClient,
    call: invoke,
    close() {
      rawClient.close();
    },
  };
}
