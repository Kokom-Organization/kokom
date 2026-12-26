import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { startFakes, fixtures } from '../src/index.ts';

test('fake JWKS and CLI share keys; fixture roles and real gRPC consumers interoperate', async (t) => {
  const servers = await startFakes({ group: 0, identity: 0, jwks: 0 });
  t.after(() => servers.close());
  const keys = createRemoteJWKSet(new URL(servers.env.IDENTITY_JWKS_URL));
  const user = await jwtVerify(await servers.token(), keys, {
    issuer: 'kokom-identity',
    algorithms: ['RS256'],
  });
  assert.equal(user.payload.sub, fixtures.alice);
  assert.equal(user.payload.role, 'USER');
  const child = spawn(process.execPath, ['src/cli.ts', 'token', 'admin'], {
    env: { ...process.env, FAKE_JWKS_PORT: new URL(servers.env.IDENTITY_JWKS_URL).port },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (bytes) => {
    output += bytes;
  });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  assert.equal(code, 0);
  const admin = await jwtVerify(output.trim(), keys, {
    issuer: 'kokom-identity',
    algorithms: ['RS256'],
  });
  assert.equal(admin.payload.sub, fixtures.admin);
  assert.equal(admin.payload.role, 'ADMIN');
  const { createGrpcClient } = await import('@kokom/grpc');
  const group = createGrpcClient({
    protoPath: '../../proto/group/v1/group.proto',
    packageName: 'kokom.group.v1',
    serviceName: 'GroupService',
    address: servers.env.GROUP_GRPC_ADDR,
  });
  t.after(() => group.close());
  const member = await group.call(
    'isMember',
    { groupId: fixtures.group, userId: fixtures.alice },
    { authorization: `Bearer ${output.trim()}` },
  );
  assert.equal(member.isMember, true);
  assert.equal(servers.forwardedToken, true);
});
test('production never starts fake servers', async () => {
  const original = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    await assert.rejects(startFakes({ group: 0, identity: 0, jwks: 0 }), /development-only/);
  } finally {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  }
});
