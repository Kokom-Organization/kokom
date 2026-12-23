import { fileURLToPath } from 'node:url';
import { createGrpcClient, GrpcClientError } from '@kokom/grpc';
import { AppError } from '../adapters/common.ts';

export type CallClient = {
  startGroupCall(
    input: { groupId: string; initiatorId: string; eventId: string; video: boolean },
    meta: { authorization: string; requestId?: string },
  ): Promise<{ callId: string; roomName: string }>;
  close(): void;
};

// Consumer snapshot of Kokom v0.3 section 7; switch to proto/call/v1/call.proto once M3 merges it.
const callProtoPath = fileURLToPath(new URL('../../contracts/call.proto', import.meta.url));

export function createCallClient(options: {
  address: string;
  tlsEnabled?: boolean;
  caFile?: string;
}): CallClient {
  const client = createGrpcClient({
    address: options.address,
    protoPath: callProtoPath,
    packageName: 'kokom.call.v1',
    serviceName: 'CallService',
    tlsEnabled: options.tlsEnabled,
    caFile: options.caFile,
  });

  return {
    async startGroupCall(input, meta) {
      try {
        return await client.call<
          { groupId: string; initiatorId: string; eventId: string; video: boolean },
          { callId: string; roomName: string }
        >('startGroupCall', input, meta);
      } catch (error) {
        if (error instanceof GrpcClientError) {
          throw new AppError(error.code, error.message);
        }
        throw new AppError('INTERNAL', 'Call service request failed');
      }
    },

    close() {
      client.close();
    },
  };
}
