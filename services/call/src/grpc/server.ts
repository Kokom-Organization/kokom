import { AppError } from '@kokom/common';
import { fileURLToPath } from 'node:url';
import type { ServiceDefinition } from '@grpc/grpc-js';
import { createGrpcServer, loadProtoPackage, wrapUnaryHandler } from '@kokom/grpc';
import type { AuthVerifier } from '@kokom/auth-verify';
import type { CallService } from '../services/call.service.ts';
import type { Config } from '../config.ts';
import { startInput } from '../http/controllers/call.controller.ts';
export function buildCallGrpcServer(
  service: CallService,
  auth: AuthVerifier,
  config: Pick<Config, 'GRPC_TLS_ENABLED' | 'GRPC_CA_FILE' | 'GRPC_KEY_FILE' | 'GRPC_CERT_FILE'>,
) {
  const server = createGrpcServer({
    serviceName: 'call',
    tlsEnabled: config.GRPC_TLS_ENABLED,
    caFile: config.GRPC_CA_FILE,
    keyFile: config.GRPC_KEY_FILE,
    certFile: config.GRPC_CERT_FILE,
  });
  const pkg = loadProtoPackage({
    protoPath: fileURLToPath(new URL('../../../../proto/call/v1/call.proto', import.meta.url)),
  }) as unknown as { kokom: { call: { v1: { CallService: { service: ServiceDefinition } } } } };
  server.addService(pkg.kokom.call.v1.CallService.service, {
    startGroupCall: wrapUnaryHandler(
      async (
        input: { groupId: string; initiatorId: string; eventId: string; video: boolean },
        context,
      ) => {
        const actor = context.actor!;
        const parsed = startInput.safeParse({ ...input, eventId: input.eventId || undefined });
        if (!parsed.success) throw new AppError('VALIDATION_FAILED', 'Invalid call request');
        return service.start(parsed.data, {
          id: actor.id,
          role: actor.role === 'ADMIN' ? 'ADMIN' : 'USER',
          region: actor.region ?? null,
          organization: actor.organization ?? null,
          authorization: actor.authorization,
        });
      },
      { verifyToken: auth.createGrpcTokenVerifier() },
    ),
  });
  return server;
}
