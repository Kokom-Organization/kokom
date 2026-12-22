import * as grpc from '@grpc/grpc-js';
import { HealthImplementation } from 'grpc-health-check';
import { readFileSync } from 'node:fs';
import { toGrpcStatusError } from './errors.ts';

export type VerifiedActor = {
  id: string;
  role: string;
  region?: string;
  organization?: string;
  authorization: string;
};

export type GrpcHandlerContext = {
  requestId?: string;
  authorization?: string;
  actor?: VerifiedActor;
};

export type TokenVerifier = (authorization: string | undefined) => Promise<VerifiedActor>;

export type GrpcServerOptions = {
  serviceName: string;
  tlsEnabled?: boolean;
  keyFile?: string;
  certFile?: string;
  caFile?: string;
};

export function extractMetadataValue(metadata: grpc.Metadata, key: string): string | undefined {
  const values = metadata.get(key);
  if (values.length === 0) return undefined;
  const first = values[0];
  return typeof first === 'string' ? first : first.toString('utf8');
}

export function createServerCredentials(options: {
  tlsEnabled?: boolean;
  keyFile?: string;
  certFile?: string;
  caFile?: string;
}): grpc.ServerCredentials {
  if (!options.tlsEnabled) {
    return grpc.ServerCredentials.createInsecure();
  }
  if (!options.keyFile || !options.certFile) {
    throw new Error('GRPC_KEY_FILE and GRPC_CERT_FILE are required when GRPC_TLS_ENABLED=true');
  }
  const rootCerts = options.caFile ? readFileSync(options.caFile) : null;
  const keyCertPairs: grpc.KeyCertPair[] = [
    {
      private_key: readFileSync(options.keyFile),
      cert_chain: readFileSync(options.certFile),
    },
  ];
  return grpc.ServerCredentials.createSsl(rootCerts, keyCertPairs, Boolean(rootCerts));
}

/**
 * Wraps a unary handler with request-id extraction, optional JWT verification,
 * and automatic contract error mapping.
 */
export function wrapUnaryHandler<TRequest, TResponse>(
  handler: (request: TRequest, context: GrpcHandlerContext) => Promise<TResponse>,
  options: { verifyToken?: TokenVerifier } = {},
): grpc.handleUnaryCall<TRequest, TResponse> {
  return (call, callback) => {
    void (async () => {
      try {
        const requestId = extractMetadataValue(call.metadata, 'x-request-id');
        const authorization = extractMetadataValue(call.metadata, 'authorization');
        const actor = options.verifyToken ? await options.verifyToken(authorization) : undefined;
        const response = await handler(call.request, { requestId, authorization, actor });
        callback(null, response);
      } catch (error) {
        callback(toGrpcStatusError(error));
      }
    })();
  };
}

/**
 * Creates a gRPC server pre-configured with standard gRPC health check
 * (status starts as NOT_SERVING until listen() completes).
 */
export function createGrpcServer(options: GrpcServerOptions) {
  const server = new grpc.Server();
  const health = new HealthImplementation({
    '': 'NOT_SERVING',
    [options.serviceName]: 'NOT_SERVING',
  });
  health.addToServer(server);
  const credentials = createServerCredentials(options);

  return {
    server,
    health,
    addService(service: grpc.ServiceDefinition, implementation: grpc.UntypedServiceImplementation) {
      server.addService(service, implementation);
    },
    setServing(serving: boolean) {
      const status = serving ? 'SERVING' : 'NOT_SERVING';
      health.setStatus('', status);
      health.setStatus(options.serviceName, status);
    },
    listen(port: number, host = '0.0.0.0'): Promise<number> {
      return new Promise((resolve, reject) => {
        server.bindAsync(`${host}:${port}`, credentials, (error, boundPort) => {
          if (error) {
            reject(error);
            return;
          }
          health.setStatus('', 'SERVING');
          health.setStatus(options.serviceName, 'SERVING');
          resolve(boundPort);
        });
      });
    },
    close(): Promise<void> {
      health.setStatus('', 'NOT_SERVING');
      health.setStatus(options.serviceName, 'NOT_SERVING');
      return new Promise((resolve) => {
        server.tryShutdown(() => resolve());
      });
    },
  };
}
