import * as grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { generateKeyPair, exportJWK, exportSPKI, SignJWT } from 'jose';
import { HealthImplementation } from 'grpc-health-check';

import { fixtures, TEST_USERS, DEFAULT_TEST_RULES } from './fixtures.ts';
export { fixtures };

export async function startFakes(ports = { group: 5003, identity: 5001, jwks: 4001 }) {
  if (process.env.NODE_ENV === 'production') throw new Error('Fakes are development-only');
  const bindHost = process.env.FAKE_BIND_HOST ?? '127.0.0.1';
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = {
    ...(await exportJWK(publicKey)),
    kid: 'kokom-test-' + randomUUID(),
    alg: 'RS256',
    use: 'sig',
  };
  async function token(id: string = fixtures.alice) {
    const user = Object.values(TEST_USERS).find((user) => user.id === id);
    if (!user) throw new Error('Unknown fixture user');
    return new SignJWT({ role: user.role, region: user.region, org: user.organization })
      .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
      .setSubject(id)
      .setIssuer('kokom-identity')
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(privateKey);
  }
  const jwksServer = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/__testing/token') {
      const name = url.searchParams.get('user') ?? 'alice';
      const user = Object.hasOwn(TEST_USERS, name)
        ? TEST_USERS[name as keyof typeof TEST_USERS]
        : undefined;
      if (!user) {
        response.writeHead(404).end();
        return;
      }
      void token(user.id)
        .then((accessToken) => {
          response.setHeader('Content-Type', 'application/json');
          response.setHeader('Cache-Control', 'no-store');
          response.end(JSON.stringify({ accessToken }));
        })
        .catch(() => response.writeHead(500).end());
      return;
    }
    if (request.url !== '/.well-known/jwks.json') {
      response.writeHead(404).end();
      return;
    }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((resolve, reject) => {
    jwksServer.once('error', reject);
    jwksServer.listen(ports.jwks, bindHost, resolve);
  });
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
  new HealthImplementation({ '': 'SERVING', group: 'SERVING' }).addToServer(group);
  new HealthImplementation({ '': 'SERVING', identity: 'SERVING' }).addToServer(identity);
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
      getPublicKeys(_call: unknown, callback: grpc.sendUnaryData<unknown>) {
        void exportSPKI(publicKey)
          .then((pem) => callback(null, { keys: [{ kid: jwk.kid, alg: 'RS256', pem }] }))
          .catch(callback);
      },
      getUser(
        call: grpc.ServerUnaryCall<{ userId: string }, unknown>,
        callback: grpc.sendUnaryData<unknown>,
      ) {
        const user = Object.values(TEST_USERS).find((user) => user.id === call.request.userId);
        if (!user) {
          callback({ code: grpc.status.NOT_FOUND, details: 'User not found' });
          return;
        }
        callback(null, { ...user, status: 'ACTIVE' });
      },
      getUsers(
        call: grpc.ServerUnaryCall<{ userIds: string[] }, unknown>,
        callback: grpc.sendUnaryData<unknown>,
      ) {
        callback(null, {
          users: Object.values(TEST_USERS)
            .filter((user) => call.request.userIds.includes(user.id))
            .map((user) => ({ ...user, status: 'ACTIVE' })),
        });
      },
      getEffectiveRules(_call: unknown, callback: grpc.sendUnaryData<unknown>) {
        callback(null, {
          values: Object.fromEntries(
            Object.entries(DEFAULT_TEST_RULES).map(([key, value]) => [key, JSON.stringify(value)]),
          ),
        });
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
  let groupPort: number, identityPort: number;
  try {
    groupPort = await bind(group, ports.group);
    identityPort = await bind(identity, ports.identity);
  } catch (error) {
    group.forceShutdown();
    identity.forceShutdown();
    jwksServer.close();
    throw error;
  }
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
    token,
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
