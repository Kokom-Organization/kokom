import * as grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

export const fixtures = {
  alice: '00000000-0000-4000-8000-000000000001',
  bob: '00000000-0000-4000-8000-000000000002',
  group: '00000000-0000-4000-8000-000000000010',
};

export async function startFakes(ports = { group: 5003, identity: 5001, jwks: 4001 }) {
  if (process.env.NODE_ENV === 'production') throw new Error('Fakes are development-only');
  const bindHost = process.env.FAKE_BIND_HOST ?? '127.0.0.1';
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: 'expense-local-test-' + randomUUID(),
    alg: 'RS256',
    use: 'sig',
  };
  const jwksServer = createServer((request, response) => {
    if (request.url !== '/.well-known/jwks.json') {
      response.writeHead(404).end();
      return;
    }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((resolve) => jwksServer.listen(ports.jwks, bindHost, resolve));
  function definition(file: string) {
    return grpc.loadPackageDefinition(
      loadSync(fileURLToPath(new URL('../../../proto/' + file, import.meta.url)), {
        keepCase: false,
        defaults: true,
        arrays: true,
      }),
    ) as unknown as {
      kokom: Record<string, { v1: Record<string, { service: grpc.ServiceDefinition }> }>;
    };
  }
  const group = new grpc.Server(),
    identity = new grpc.Server();
  let receivedAuthorization = false;
  let notifications = 0;
  const members = [fixtures.alice, fixtures.bob] as string[];
  group.addService(definition('group/v1/group.proto').kokom.group.v1.GroupService.service, {
    getFinancialAccess(
      call: grpc.ServerUnaryCall<{ groupId: string }, unknown>,
      callback: grpc.sendUnaryData<unknown>,
    ) {
      callback(null, {
        canRead: call.request.groupId === fixtures.group,
        canWrite: call.request.groupId === fixtures.group,
      });
    },
    isMember(
      call: grpc.ServerUnaryCall<{ groupId: string; userId: string }, unknown>,
      callback: grpc.sendUnaryData<unknown>,
    ) {
      receivedAuthorization = Boolean(call.metadata.get('authorization').length);
      callback(null, {
        isMember: call.request.groupId === fixtures.group && members.includes(call.request.userId),
        role: 'MEMBER',
      });
    },
    listMembers(
      call: grpc.ServerUnaryCall<{ groupId: string }, unknown>,
      callback: grpc.sendUnaryData<unknown>,
    ) {
      callback(null, {
        members:
          call.request.groupId === fixtures.group
            ? members.map((userId) => ({ userId, role: 'MEMBER' }))
            : [],
      });
    },
    notifyMembers(_call: unknown, callback: grpc.sendUnaryData<unknown>) {
      notifications++;
      callback(null, { notified: 2 });
    },
  });
  identity.addService(
    definition('identity/v1/identity.proto').kokom.identity.v1.IdentityService.service,
    {
      getEffectiveRules(_call: unknown, callback: grpc.sendUnaryData<unknown>) {
        callback(null, { values: { 'feature.expenses': 'true' } });
      },
    },
  );
  async function bind(server: grpc.Server, port: number) {
    return new Promise<number>((resolve, reject) =>
      server.bindAsync(
        bindHost + ':' + port,
        grpc.ServerCredentials.createInsecure(),
        (error, actual) => (error ? reject(error) : resolve(actual)),
      ),
    );
  }
  const groupPort = await bind(group, ports.group);
  const identityPort = await bind(identity, ports.identity);
  const address = jwksServer.address();
  const jwksPort = typeof address === 'object' && address ? address.port : ports.jwks;
  return {
    env: {
      GROUP_GRPC_ADDR: '127.0.0.1:' + groupPort,
      IDENTITY_GRPC_ADDR: '127.0.0.1:' + identityPort,
      IDENTITY_JWKS_URL: 'http://127.0.0.1:' + jwksPort + '/.well-known/jwks.json',
      NODE_ENV: 'test',
      AUTH_ALLOW_TEST_KEY: 'true',
    },
    async token(id: string = fixtures.alice) {
      return new SignJWT({ role: 'USER', region: 'IN', org: 'test' })
        .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
        .setSubject(id)
        .setIssuer('kokom-identity')
        .setIssuedAt()
        .setExpirationTime('15m')
        .sign(privateKey);
    },
    get forwardedToken() {
      return receivedAuthorization;
    },
    get notificationCount() {
      return notifications;
    },
    async close() {
      group.forceShutdown();
      identity.forceShutdown();
      await new Promise<void>((resolve) => jwksServer.close(() => resolve()));
    },
  };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const fakes = await startFakes();
  console.log('Development-only fixtures', fixtures);
  console.log('Alice access token:', await fakes.token());
  console.log('Bob access token:', await fakes.token(fixtures.bob));
  process.once('SIGINT', () => {
    void fakes.close();
  });
}
