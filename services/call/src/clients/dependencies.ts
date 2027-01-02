import { createGrpcClient } from '@kokom/grpc';
import { fileURLToPath } from 'node:url';
import { AppError } from '@kokom/common';
import type { Config } from '../config.ts';
export function createDependencies(config: Config) {
  const options = {
    tlsEnabled: config.GRPC_TLS_ENABLED,
    caFile: config.GRPC_CA_FILE,
    keyFile: config.GRPC_KEY_FILE,
    certFile: config.GRPC_CERT_FILE,
  };
  const group = createGrpcClient({
    ...options,
    address: config.GROUP_GRPC_ADDR,
    protoPath: fileURLToPath(new URL('../../../../proto/group/v1/group.proto', import.meta.url)),
    packageName: 'kokom.group.v1',
    serviceName: 'GroupService',
  });
  const identity = createGrpcClient({
    ...options,
    address: config.IDENTITY_GRPC_ADDR,
    protoPath: fileURLToPath(
      new URL('../../../../proto/identity/v1/identity.proto', import.meta.url),
    ),
    packageName: 'kokom.identity.v1',
    serviceName: 'IdentityService',
  });
  return {
    async names(userIds: string[], authorization: string) {
      const profiles: Array<{ id: string; name: string }> = [];
      for (let offset = 0; offset < userIds.length; offset += 100) {
        const result = await identity.call<object, { users: Array<{ id: string; name: string }> }>(
          'getUsers',
          { userIds: userIds.slice(offset, offset + 100) },
          { authorization },
        );
        profiles.push(...result.users.map((user) => ({ id: user.id, name: user.name })));
      }
      return profiles;
    },
    async member(groupId: string, userId: string, authorization: string) {
      const result = await group.call<object, { isMember: boolean }>(
        'isMember',
        { groupId, userId },
        { authorization },
      );
      if (!result.isMember) throw new AppError('FORBIDDEN', 'Active group membership required');
    },
    async rules(userId: string, authorization: string) {
      const result = await identity.call<object, { values: Record<string, string> }>(
        'getEffectiveRules',
        { userId },
        { authorization },
      );
      return result.values;
    },
    async ring(groupId: string, userId: string, authorization: string) {
      await group.call(
        'notifyMembers',
        {
          groupId,
          title: 'Incoming call',
          body: 'A group call is ringing',
          excludeUserIds: [userId],
        },
        { authorization },
      );
    },
    close() {
      group.close();
      identity.close();
    },
  };
}
