import { createGrpcClient } from '@kokom/grpc';
import { fileURLToPath } from 'node:url';

export interface MembershipResult {
  isMember: boolean;
  role: string;
}

export interface GroupClient {
  isMember(
    groupId: string,
    userId: string,
    authorization?: string,
    requestId?: string,
  ): Promise<MembershipResult>;
  close(): void;
}

export function createGroupClient(options: {
  address: string;
  tlsEnabled?: boolean;
  caFile?: string;
}): GroupClient {
  const protoPath = fileURLToPath(
    new URL('../../../../proto/group/v1/group.proto', import.meta.url),
  );
  const client = createGrpcClient({
    address: options.address,
    protoPath,
    packageName: 'kokom.group.v1',
    serviceName: 'GroupService',
    tlsEnabled: options.tlsEnabled,
    caFile: options.caFile,
    deadlineMs: 2000,
  });

  return {
    async isMember(groupId, userId, authorization, requestId) {
      const response = await client.call<
        { groupId: string; userId: string },
        { isMember: boolean; role: string }
      >('isMember', { groupId, userId }, { authorization, requestId });
      return { isMember: Boolean(response.isMember), role: response.role ?? '' };
    },
    close() {
      client.close();
    },
  };
}
