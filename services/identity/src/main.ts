import { PrismaClient } from '@prisma/client';
import type { Server } from 'node:http';
import pino from 'pino';
import { createApp } from './app.ts';
import { createValkeyCache } from './cache/valkey.ts';
import { loadConfig } from './config.ts';
import { startGrpcServer } from './grpc/server.ts';
import { createPrismaIdentityRepository } from './repositories/identity.repo.ts';
import { createInMemoryIdentityRepository } from './repositories/in-memory.repo.ts';
import type { IdentityRepository } from './repositories/identity.repo.ts';
import { createAdminService } from './services/admin.service.ts';
import { createAuthService } from './services/auth.service.ts';
import { createRulesService } from './services/rules.service.ts';
import { createSigningKeyManager } from './services/signing-keys.service.ts';
import { attachRulesSocket } from './ws/rules-socket.ts';

async function main() {
  const config = loadConfig(process.env);
  const logger = pino({ name: config.SERVICE_NAME, level: config.LOG_LEVEL });

  let db: PrismaClient | undefined;
  let repo: IdentityRepository;
  if (config.DATABASE_URL) {
    db = new PrismaClient();
    await db.$connect();
    repo = createPrismaIdentityRepository(db);
    logger.info('Connected to PostgreSQL');
  } else {
    repo = createInMemoryIdentityRepository(true);
    logger.warn('DATABASE_URL not set; running with development in-memory repository');
  }

  const cache = createValkeyCache(config.VALKEY_URL);
  const activeDbKeys = db ? await repo.listActiveSigningKeys() : [];
  const keyManager = await createSigningKeyManager(config.KEY_DIR, {
    extraPublicKeys: activeDbKeys.map((row) => ({
      kid: row.kid,
      alg: 'RS256' as const,
      pem: row.publicPem,
    })),
    accessTokenTtl: config.ACCESS_TOKEN_TTL,
  });

  if (db) {
    await repo.upsertSigningKey(keyManager.kid, keyManager.publicPem);
  }

  const rules = createRulesService(repo, cache);
  const auth = createAuthService(repo, cache, keyManager, rules, {
    accessTokenTtl: config.ACCESS_TOKEN_TTL,
    refreshTokenTtlDays: config.REFRESH_TOKEN_TTL_DAYS,
  });
  const admin = createAdminService(repo, cache);

  const app = createApp({
    auth,
    rules,
    admin,
    keys: keyManager,
    allowTestKey: config.AUTH_ALLOW_TEST_KEY,
    logger,
  });

  const grpc = await startGrpcServer(
    config.GRPC_PORT,
    {
      keys: keyManager.keys,
      keyManager,
      auth,
      rules,
      allowTestKey: config.AUTH_ALLOW_TEST_KEY,
    },
    {
      enabled: config.GRPC_TLS_ENABLED,
      keyFile: config.GRPC_KEY_FILE,
      certFile: config.GRPC_CERT_FILE,
    },
  );

  let http: Server;
  try {
    http = await new Promise<Server>((resolve, reject) => {
      const server = app.listen(config.HTTP_PORT, '0.0.0.0', () => resolve(server));
      server.once('error', reject);
    });
  } catch (error) {
    grpc.close();
    await cache.close();
    await db?.$disconnect();
    throw error;
  }

  grpc.ready();
  const rulesSocket = attachRulesSocket({
    httpServer: http,
    rules,
    keyManager,
    allowTestKey: config.AUTH_ALLOW_TEST_KEY,
    valkeyUrl: config.VALKEY_URL,
  });
  logger.info(
    {
      httpPort: config.HTTP_PORT,
      grpcPort: grpc.port,
      wsPath: '/ws/rules',
      kid: keyManager.kid,
      database: Boolean(db),
    },
    'Identity started',
  );

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const timeout = setTimeout(() => process.exit(1), 10000).unref();
    grpc.close();
    void rulesSocket.close().finally(() => {
      http.close((error) => {
        void Promise.allSettled([cache.close(), db?.$disconnect()]).finally(() => {
          clearTimeout(timeout);
          if (error) process.exitCode = 1;
        });
      });
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

main().catch((error: unknown) => {
  if (
    error instanceof Error &&
    error.message.startsWith('Invalid or unsupported Identity configuration:')
  ) {
    pino({ name: 'identity' }).error(error.message);
  } else {
    pino({ name: 'identity' }).error({ err: error }, 'Identity startup failed');
  }
  process.exitCode = 1;
});
