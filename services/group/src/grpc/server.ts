import { fileURLToPath } from 'node:url';
import type { ServiceDefinition } from '@grpc/grpc-js';
import type { AuthVerifier } from '@kokom/auth-verify';
import { createGrpcServer, loadProtoPackage } from '@kokom/grpc';
import type { GroupService } from '../services/group.service.ts';
import type { NotificationService } from '../services/notification.service.ts';
import { createGroupGrpcHandlers } from './handlers/group.handler.ts';

const groupProtoPath = fileURLToPath(
  new URL('../../../../proto/group/v1/group.proto', import.meta.url),
);

export function buildGroupGrpcServer(options: {
  serviceName: string;
  tlsEnabled?: boolean;
  keyFile?: string;
  certFile?: string;
  caFile?: string;
  groupService: GroupService;
  notificationService: NotificationService;
  auth: Pick<AuthVerifier, 'createGrpcTokenVerifier'>;
  verifyExpenseService?: (
    authorization?: string,
  ) => Promise<{ id: string; role: string; authorization: string }>;
}) {
  const server = createGrpcServer({
    serviceName: options.serviceName,
    tlsEnabled: options.tlsEnabled,
    keyFile: options.keyFile,
    certFile: options.certFile,
    caFile: options.caFile,
  });

  const pkg = loadProtoPackage({ protoPath: groupProtoPath }) as unknown as {
    kokom: { group: { v1: { GroupService: { service: ServiceDefinition } } } };
  };
  const handlers = createGroupGrpcHandlers({
    groupService: options.groupService,
    notificationService: options.notificationService,
    auth: options.auth,
    verifyExpenseService: options.verifyExpenseService,
  });

  server.addService(pkg.kokom.group.v1.GroupService.service, handlers);
  return server;
}
