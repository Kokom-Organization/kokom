import { fileURLToPath } from 'node:url';
import { createGrpcClient, GrpcClientError } from '@kokom/grpc';
import { AppError } from '../adapters/common.ts';

export type GroupClient = {
  isMember(
    groupId: string,
    userId: string,
    meta: { authorization: string; requestId?: string },
  ): Promise<{ isMember: boolean; role: string }>;
  notifyMembers(
    input: { groupId: string; title: string; body: string; excludeUserIds?: string[] },
    meta: { authorization: string; requestId?: string },
  ): Promise<{ notified: number }>;
  close(): void;
};

const groupProtoPath = fileURLToPath(
  new URL('../../../../proto/group/v1/group.proto', import.meta.url),
);

function mapError(error: unknown): never {
  if (error instanceof GrpcClientError) {
    throw new AppError(error.code, error.message);
  }
  throw new AppError('INTERNAL', 'Group service call failed');
}

export function createGroupClient(options: {
  address: string;
  tlsEnabled?: boolean;
  caFile?: string;
}): GroupClient {
  const client = createGrpcClient({
    address: options.address,
    protoPath: groupProtoPath,
    packageName: 'kokom.group.v1',
    serviceName: 'GroupService',
    tlsEnabled: options.tlsEnabled,
    caFile: options.caFile,
  });

  return {
    async isMember(groupId, userId, meta) {
      try {
        return await client.call<
          { groupId: string; userId: string },
          { isMember: boolean; role: string }
        >('isMember', { groupId, userId }, meta);
      } catch (error) {
        mapError(error);
      }
    },

    async notifyMembers(input, meta) {
      try {
        return await client.call<
          { groupId: string; title: string; body: string; excludeUserIds: string[] },
          { notified: number }
        >(
          'notifyMembers',
          {
            groupId: input.groupId,
            title: input.title,
            body: input.body,
            excludeUserIds: input.excludeUserIds ?? [],
          },
          meta,
        );
      } catch (error) {
        mapError(error);
      }
    },

    close() {
      client.close();
    },
  };
}
