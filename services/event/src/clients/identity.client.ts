import { fileURLToPath } from 'node:url';
import { createGrpcClient, GrpcClientError } from '@kokom/grpc';
import { AppError } from '../adapters/common.ts';

export type IdentityClient = {
  getEffectiveRules(
    userId: string,
    meta: { authorization: string; requestId?: string },
  ): Promise<Record<string, string>>;
  close(): void;
};

const identityProtoPath = fileURLToPath(
  new URL('../../../../proto/identity/v1/identity.proto', import.meta.url),
);

export function createIdentityClient(options: {
  address: string;
  tlsEnabled?: boolean;
  caFile?: string;
}): IdentityClient {
  const client = createGrpcClient({
    address: options.address,
    protoPath: identityProtoPath,
    packageName: 'kokom.identity.v1',
    serviceName: 'IdentityService',
    tlsEnabled: options.tlsEnabled,
    caFile: options.caFile,
  });

  return {
    async getEffectiveRules(userId, meta) {
      try {
        const result = await client.call<{ userId: string }, { values: Record<string, string> }>(
          'getEffectiveRules',
          { userId },
          meta,
        );
        return result.values ?? {};
      } catch (error) {
        if (error instanceof GrpcClientError) {
          throw new AppError(error.code, error.message);
        }
        throw new AppError('INTERNAL', 'Identity service call failed');
      }
    },

    close() {
      client.close();
    },
  };
}
