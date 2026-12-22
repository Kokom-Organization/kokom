import { loadPackageDefinition, Server, ServerCredentials } from '@grpc/grpc-js';
import type { ServiceClientConstructor } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { HealthImplementation } from 'grpc-health-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PublicSigningKey } from '../services/signing-keys.service.ts';
import { createIdentityHandlers } from './handlers/identity.handlers.ts';
import type { IdentityGrpcDependencies } from './handlers/identity.handlers.ts';

const protoPath = fileURLToPath(
  new URL('../../../../proto/identity/v1/identity.proto', import.meta.url),
);

export interface GrpcTlsOptions {
  enabled: boolean;
  keyFile?: string;
  certFile?: string;
}

export async function startGrpcServer(
  port: number,
  keysOrDeps: PublicSigningKey[] | IdentityGrpcDependencies,
  tls?: GrpcTlsOptions,
) {
  // Match services/expense/src/integrations/access.ts proto-loader options exactly.
  const definition = loadPackageDefinition(
    loadSync(protoPath, { keepCase: false, defaults: true, arrays: true }),
  ) as unknown as {
    kokom: { identity: { v1: { IdentityService: ServiceClientConstructor } } };
  };
  const server = new Server();
  const health = new HealthImplementation({ '': 'NOT_SERVING', identity: 'NOT_SERVING' });
  health.addToServer(server);

  const deps: IdentityGrpcDependencies = Array.isArray(keysOrDeps)
    ? { keys: keysOrDeps }
    : keysOrDeps;
  server.addService(
    definition.kokom.identity.v1.IdentityService.service,
    createIdentityHandlers(deps),
  );

  const credentials =
    tls?.enabled && tls.keyFile && tls.certFile
      ? ServerCredentials.createSsl(
          null,
          [
            {
              private_key: readFileSync(tls.keyFile),
              cert_chain: readFileSync(tls.certFile),
            },
          ],
          false,
        )
      : ServerCredentials.createInsecure();

  const boundPort = await new Promise<number>((resolve, reject) => {
    server.bindAsync(`0.0.0.0:${port}`, credentials, (error, bound) => {
      if (error) reject(error);
      else resolve(bound);
    });
  }).catch((error: unknown) => {
    server.forceShutdown();
    throw error;
  });

  return {
    port: boundPort,
    ready() {
      health.setStatus('', 'SERVING');
      health.setStatus('identity', 'SERVING');
    },
    close() {
      health.setStatus('', 'NOT_SERVING');
      health.setStatus('identity', 'NOT_SERVING');
      server.forceShutdown();
    },
  };
}
