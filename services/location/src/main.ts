import { createAuthVerifier } from '@kokom/auth-verify';
import { createRulesClient } from '@kokom/rules';
import { PrismaClient } from '@prisma/client';
import type { Server } from 'node:http';
import pino from 'pino';
import { createApp } from './app.ts';
import { createValkeyCache } from './cache/valkey.ts';
import { createGroupClient } from './clients/group.client.ts';
import { loadConfig } from './config.ts';
import { createLocationGrpcServer } from './grpc/server.ts';
import { createInMemoryLocationRepository } from './repositories/in-memory.repo.ts';
import { createPrismaLocationRepository } from './repositories/location.repo.ts';
import type { LocationRepository } from './repositories/location.repo.ts';
import { createLocationService } from './services/location.service.ts';
import { attachLocationSocket } from './ws/location-socket.ts';

async function main() {
  const config = loadConfig(process.env);
  const logger = pino({ name: config.SERVICE_NAME, level: config.LOG_LEVEL });

  let db: PrismaClient | undefined;
  let repo: LocationRepository;
  if (config.DATABASE_URL) {
    db = new PrismaClient();
    await db.$connect();
    repo = createPrismaLocationRepository(db);
    logger.info('Connected to PostgreSQL');
  } else {
    repo = createInMemoryLocationRepository();
    logger.warn('DATABASE_URL not set; running with development in-memory repository');
  }

  const cache = createValkeyCache(config.VALKEY_URL);
  const auth = createAuthVerifier({
    jwksUrl: config.IDENTITY_JWKS_URL,
    allowTestKey: config.AUTH_ALLOW_TEST_KEY,
    keyStore: cache,
  });
  await auth.warmup().catch(() => {
    logger.warn('Identity JWKS unavailable during startup; will retry on first request');
  });

  const rules = createRulesClient({
    identityGrpcAddr: config.IDENTITY_GRPC_ADDR,
    valkeyUrl: config.VALKEY_URL,
    cacheStore: cache,
  });
  await rules.startSubscriber().catch(() => {
    logger.warn('Valkey rules.updated subscriber unavailable during startup');
  });

  const groupClient = createGroupClient({
    address: config.GROUP_GRPC_ADDR,
    tlsEnabled: config.GRPC_TLS_ENABLED,
    caFile: config.GRPC_CA_FILE,
  });
  const location = createLocationService(repo, cache, groupClient, {
    throttleMs: config.POSITION_THROTTLE_MS,
  });

  const app = createApp({ location, auth, rules, logger });
  const grpcServer = createLocationGrpcServer({
    enabled: config.GRPC_TLS_ENABLED,
    keyFile: config.GRPC_KEY_FILE,
    certFile: config.GRPC_CERT_FILE,
    caFile: config.GRPC_CA_FILE,
  });
  const grpcPort = await grpcServer.listen(config.GRPC_PORT);

  let http: Server;
  try {
    http = await new Promise<Server>((resolve, reject) => {
      const server = app.listen(config.HTTP_PORT, '0.0.0.0', () => resolve(server));
      server.once('error', reject);
    });
  } catch (error) {
    await grpcServer.close();
    groupClient.close();
    await rules.close();
    await cache.close();
    await db?.$disconnect();
    throw error;
  }

  const socketHandle = attachLocationSocket({
    httpServer: http,
    location,
    auth,
    groupClient,
    valkeyUrl: config.VALKEY_URL,
  });

  // Periodic expiry cleanup (clears coordinates on expired/stopped shares & deletes expired pins).
  const cleanupTimer = setInterval(() => {
    void location.cleanupExpired().catch((err: unknown) => {
      logger.warn({ err }, 'Location expiry cleanup failed');
    });
  }, config.CLEANUP_INTERVAL_MS).unref();

  logger.info(
    {
      httpPort: config.HTTP_PORT,
      grpcPort,
      wsPath: '/ws/location',
      database: Boolean(db),
    },
    'Location service started',
  );

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(cleanupTimer);
    const timeout = setTimeout(() => process.exit(1), 10000).unref();
    void Promise.allSettled([socketHandle.close(), grpcServer.close()]).finally(() => {
      http.close((error) => {
        groupClient.close();
        void Promise.allSettled([rules.close(), cache.close(), db?.$disconnect()]).finally(() => {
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
    error.message.startsWith('Invalid or unsupported Location configuration:')
  ) {
    pino({ name: 'location' }).error(error.message);
  } else {
    pino({ name: 'location' }).error({ err: error }, 'Location startup failed');
  }
  process.exitCode = 1;
});
