import { createExpenseServiceSigner } from '@kokom/auth-verify';
import * as grpc from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { service as healthService } from 'grpc-health-check';
import { jwtVerify } from 'jose';
import { cachedJwks } from './jwks.ts';
import type { PublicKeyStore } from './jwks.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../http/errors.ts';

export type Actor = { id: string; authorization: string; expiresAt?: number };
export type Access = {
  authenticate(authorization?: string): Promise<Actor>;
  member(groupId: string, actor: Actor): Promise<void>;
  financial(groupId: string, actor: Actor, write: boolean): Promise<void>;
  notifyEvent?(event: {
    id: string;
    groupId: string;
    actorId: string;
    body: string;
  }): Promise<void>;
  participants(groupId: string, ids: string[], actor: Actor): Promise<void>;
  feature(actor: Actor): Promise<void>;
  notify(groupId: string, actor: Actor, body: string): Promise<void>;
};

// Dynamic proto loading is confined to this adapter.
type RpcClient = grpc.Client & Record<string, Function>;

export function createAccess(env: NodeJS.ProcessEnv = process.env, keyStore?: PublicKeyStore) {
  const production = env.NODE_ENV === 'production';
  if (production && (env.GRPC_TLS_ENABLED !== 'true' || env.AUTH_ALLOW_TEST_KEY === 'true')) {
    throw new Error('Production requires gRPC TLS and forbids test keys');
  }
  const credentials =
    env.GRPC_TLS_ENABLED === 'true'
      ? grpc.credentials.createSsl(
          env.GRPC_CA_FILE ? readFileSync(env.GRPC_CA_FILE) : undefined,
          env.GRPC_KEY_FILE ? readFileSync(env.GRPC_KEY_FILE) : undefined,
          env.GRPC_CERT_FILE ? readFileSync(env.GRPC_CERT_FILE) : undefined,
        )
      : grpc.credentials.createInsecure();
  function client(file: string, namespace: 'group' | 'identity', name: string, address: string) {
    const definition = loadSync(fileURLToPath(new URL(file, import.meta.url)), {
      keepCase: false,
      defaults: true,
      arrays: true,
    });
    const root = grpc.loadPackageDefinition(definition) as unknown as {
      kokom: Record<
        string,
        { v1: Record<string, new (a: string, c: grpc.ChannelCredentials) => RpcClient> }
      >;
    };
    return new root.kokom[namespace].v1[name](address, credentials);
  }
  const group = client(
    '../../../../proto/group/v1/group.proto',
    'group',
    'GroupService',
    env.GROUP_GRPC_ADDR ?? 'localhost:5003',
  );
  const identity = client(
    '../../../../proto/identity/v1/identity.proto',
    'identity',
    'IdentityService',
    env.IDENTITY_GRPC_ADDR ?? 'localhost:5001',
  );
  const jwks = cachedJwks(
    new URL(env.IDENTITY_JWKS_URL ?? 'http://localhost:4001/.well-known/jwks.json'),
    keyStore,
  );
  async function rpc<T>(
    target: RpcClient,
    method: string,
    input: object,
    actor: Actor,
  ): Promise<T> {
    const metadata = new grpc.Metadata();
    metadata.set('authorization', actor.authorization);
    return new Promise((resolve, reject) => {
      target[method](
        input,
        metadata,
        { deadline: Date.now() + 2000 },
        (error: grpc.ServiceError | null, result: T) => {
          if (!error) return resolve(result);
          console.warn(
            JSON.stringify({
              level: 'warn',
              service: 'expense',
              event: 'dependency_rpc_failed',
              dependency: target === group ? 'group' : 'identity',
              method,
              grpcCode: error.code,
            }),
          );
          const map: Record<number, [number, string]> = {
            3: [400, 'VALIDATION_FAILED'],
            16: [401, 'UNAUTHORIZED'],
            7: [403, 'FORBIDDEN'],
            5: [404, 'NOT_FOUND'],
            6: [409, 'CONFLICT'],
            9: [422, 'RULE_VIOLATION'],
          };
          const [status, code] = map[error.code] ?? [503, 'INTERNAL'];
          reject(new HttpError(status, code, 'A required service could not complete the request'));
        },
      );
    });
  }
  const HealthClient = grpc.makeGenericClientConstructor(healthService, 'Health');
  const healthClients = [
    new HealthClient(env.GROUP_GRPC_ADDR ?? 'localhost:5003', credentials),
    new HealthClient(env.IDENTITY_GRPC_ADDR ?? 'localhost:5001', credentials),
  ];
  const signServiceToken = env.EXPENSE_SERVICE_PRIVATE_KEY_FILE
    ? createExpenseServiceSigner(readFileSync(env.EXPENSE_SERVICE_PRIVATE_KEY_FILE, 'utf8'))
    : undefined;
  const access: Access = {
    async financial(groupId, actor, write) {
      const result = await rpc<{ canRead: boolean; canWrite: boolean }>(
        group,
        'getFinancialAccess',
        { groupId },
        actor,
      );
      if (write ? !result.canWrite : !result.canRead)
        throw new HttpError(
          403,
          'FORBIDDEN',
          write
            ? 'Active membership in a non-disbanded group required'
            : 'Financial history access denied',
        );
    },
    ...(signServiceToken
      ? {
          async notifyEvent(event: { id: string; groupId: string; actorId: string; body: string }) {
            const authorization = await (await signServiceToken)();
            await rpc(
              group,
              'notifyExpense',
              {
                eventId: event.id,
                groupId: event.groupId,
                actorId: event.actorId,
                body: event.body,
              },
              { id: 'expense', authorization },
            );
          },
        }
      : {}),
    async authenticate(authorization) {
      if (!authorization?.startsWith('Bearer '))
        throw new HttpError(401, 'UNAUTHORIZED', 'Bearer token required');
      try {
        const { payload, protectedHeader } = await jwtVerify(authorization.slice(7), jwks, {
          issuer: 'kokom-identity',
          algorithms: ['RS256'],
          requiredClaims: ['sub', 'exp', 'iat'],
        });
        if (
          ['expense-local-test', 'kokom-test-'].some((prefix) =>
            protectedHeader.kid?.startsWith(prefix),
          ) &&
          env.AUTH_ALLOW_TEST_KEY !== 'true'
        )
          throw new Error('Test keys disabled');
        if (!payload.sub || !['USER', 'ADMIN'].includes(String(payload.role)))
          throw new Error('Invalid claims');
        return { id: payload.sub, authorization, expiresAt: payload.exp! * 1000 };
      } catch {
        throw new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired access token');
      }
    },
    async member(groupId, actor) {
      const result = await rpc<{ isMember: boolean }>(
        group,
        'isMember',
        { groupId, userId: actor.id },
        actor,
      );
      if (!result.isMember) throw new HttpError(403, 'FORBIDDEN', 'Group membership required');
    },
    async participants(groupId, ids, actor) {
      const result = await rpc<{ members: { userId: string }[] }>(
        group,
        'listMembers',
        { groupId },
        actor,
      );
      const members = new Set(result.members.map((member) => member.userId));
      if (ids.some((id) => !members.has(id)))
        throw new HttpError(
          422,
          'RULE_VIOLATION',
          'Payer and participants must belong to the group',
        );
    },
    async feature(actor) {
      const result = await rpc<{ values: Record<string, string> }>(
        identity,
        'getEffectiveRules',
        { userId: actor.id },
        actor,
      );
      if (result.values['feature.expenses'] !== 'true')
        throw new HttpError(403, 'FEATURE_DISABLED', 'Expenses are disabled');
    },
    async notify(groupId, actor, body) {
      await rpc(
        group,
        'notifyMembers',
        {
          groupId,
          title: 'Expense update',
          body,
          excludeUserIds: [actor.id],
        },
        actor,
      );
    },
  };
  return {
    access,
    warmup: async () => {
      await signServiceToken;
      await jwks.warmup();
    },
    async ready() {
      await signServiceToken;
      await jwks.warmup();
      await Promise.all([
        ...healthClients.map(
          (target) =>
            new Promise<void>((resolve, reject) => {
              target.check(
                { service: '' },
                { deadline: Date.now() + 1500 },
                (error: Error | null, result: { status: number | string }) => {
                  if (error) reject(error);
                  else if (result.status === 1 || result.status === 'SERVING') resolve();
                  else reject(new Error('Dependency is not serving'));
                },
              );
            }),
        ),
        ...[group, identity].map(
          (target) =>
            new Promise<void>((resolve, reject) => {
              target.waitForReady(Date.now() + 1500, (error) =>
                error ? reject(error) : resolve(),
              );
            }),
        ),
      ]);
    },
    close() {
      for (const target of healthClients) target.close();
      group.close();
      identity.close();
    },
  };
}
