import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as grpc from '@grpc/grpc-js';
import {
  DEFAULT_GRPC_DEADLINE_MS,
  GrpcClientError,
  buildCallMetadata,
  createGrpcClient,
  createGrpcServer,
  loadProtoPackage,
  mapGrpcError,
  toGrpcStatusError,
  wrapUnaryHandler,
} from '../src/index.ts';

const groupProtoPath = fileURLToPath(
  new URL('../../../proto/group/v1/group.proto', import.meta.url),
);

test('mapGrpcError matches Kokom section 7 contract', () => {
  assert.deepEqual(mapGrpcError({ code: grpc.status.INVALID_ARGUMENT, details: 'bad input' }), {
    httpStatus: 400,
    code: 'VALIDATION_FAILED',
    message: 'bad input',
    grpcStatus: grpc.status.INVALID_ARGUMENT,
  });
  assert.equal(mapGrpcError({ code: grpc.status.UNAUTHENTICATED }).code, 'UNAUTHORIZED');
  assert.equal(mapGrpcError({ code: grpc.status.PERMISSION_DENIED }).code, 'FORBIDDEN');
  assert.equal(mapGrpcError({ code: grpc.status.NOT_FOUND }).code, 'NOT_FOUND');
  assert.equal(mapGrpcError({ code: grpc.status.ALREADY_EXISTS }).code, 'CONFLICT');
  assert.equal(mapGrpcError({ code: grpc.status.FAILED_PRECONDITION }).code, 'RULE_VIOLATION');
  assert.equal(mapGrpcError({ code: grpc.status.UNAVAILABLE }).code, 'INTERNAL');
  assert.equal(mapGrpcError({ code: grpc.status.UNKNOWN }).httpStatus, 500);
});

test('toGrpcStatusError maps AppError codes and hides unknown errors', () => {
  const mapped = toGrpcStatusError({ code: 'RULE_VIOLATION', message: 'Group is full' });
  assert.equal(mapped.code, grpc.status.FAILED_PRECONDITION);
  assert.equal(mapped.details, 'Group is full');

  const internal = toGrpcStatusError(new Error('secret database password'));
  assert.equal(internal.code, grpc.status.INTERNAL);
  assert.equal(internal.details, 'Internal server error');
});

test('buildCallMetadata forwards authorization and request id', () => {
  const metadata = buildCallMetadata({
    authorization: 'Bearer test-token',
    requestId: 'req-123',
  });
  assert.deepEqual(metadata.get('authorization'), ['Bearer test-token']);
  assert.deepEqual(metadata.get('x-request-id'), ['req-123']);
  assert.equal(DEFAULT_GRPC_DEADLINE_MS, 2000);
});

test('server and client round-trip GroupService with token forwarding and error mapping', async (context) => {
  const proto = loadProtoPackage({ protoPath: groupProtoPath });
  const serviceDef = proto.kokom.group.v1.GroupService.service;

  let seenAuth;
  let seenRequestId;
  const server = createGrpcServer({ serviceName: 'group' });
  server.addService(serviceDef, {
    isMember: wrapUnaryHandler(
      async (req, ctx) => {
        seenAuth = ctx.authorization;
        seenRequestId = ctx.requestId;
        if (req.groupId === 'missing') {
          throw { code: 'NOT_FOUND', message: 'Group not found' };
        }
        return { isMember: true, role: 'OWNER' };
      },
      {
        async verifyToken(authorization) {
          if (authorization !== 'Bearer good-token') {
            throw { code: 'UNAUTHORIZED', message: 'Invalid token' };
          }
          return { id: 'user-1', role: 'USER', authorization };
        },
      },
    ),
  });

  const port = await server.listen(0, '127.0.0.1');
  const client = createGrpcClient({
    address: `127.0.0.1:${port}`,
    protoPath: groupProtoPath,
    packageName: 'kokom.group.v1',
    serviceName: 'GroupService',
  });
  context.after(async () => {
    client.close();
    await server.close();
  });

  const ok = await client.call(
    'isMember',
    { groupId: 'g-1', userId: 'user-1' },
    { authorization: 'Bearer good-token', requestId: 'req-abc' },
  );
  assert.deepEqual(ok, { isMember: true, role: 'OWNER' });
  assert.equal(seenAuth, 'Bearer good-token');
  assert.equal(seenRequestId, 'req-abc');

  await assert.rejects(
    client.call(
      'isMember',
      { groupId: 'missing', userId: 'user-1' },
      { authorization: 'Bearer good-token' },
    ),
    (error) =>
      error instanceof GrpcClientError && error.code === 'NOT_FOUND' && error.httpStatus === 404,
  );

  await assert.rejects(
    client.call('isMember', { groupId: 'g-1', userId: 'user-1' }, { authorization: 'Bearer bad' }),
    (error) =>
      error instanceof GrpcClientError && error.code === 'UNAUTHORIZED' && error.httpStatus === 401,
  );
});
