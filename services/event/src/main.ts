import { createAuthVerifier } from '@kokom/auth-verify';
import { createRulesClient } from '@kokom/rules';
import { PrismaClient } from '@prisma/client';
import type { Server } from 'node:http';
import { createLogger } from './adapters/common.ts';
import { createApp } from './app.ts';
import { createValkeyStore } from './cache/valkey.ts';
import { createCallClient } from './clients/call.client.ts';
import { createGroupClient } from './clients/group.client.ts';
import { createIdentityClient } from './clients/identity.client.ts';
import { loadConfig } from './config.ts';
import { buildEventGrpcServer } from './grpc/server.ts';
import { createEventRepository } from './repositories/event.repo.ts';
import { createReminderRepository } from './repositories/reminder.repo.ts';
import { createRsvpRepository } from './repositories/rsvp.repo.ts';
import { createEventService } from './services/event.service.ts';
import { createEventReminderSystem } from './workers/reminder.worker.ts';

// Section 11 start order:
// env -> logger -> Prisma -> Valkey -> public key -> HTTP app -> gRPC server
async function bootstrap() {
  // 1. Validate environment variables.
  const config = loadConfig(process.env);

  // 2. Initialize structured JSON logger.
  const logger = createLogger(config.SERVICE_NAME, config.LOG_LEVEL);

  // 3. Connect Prisma to PostgreSQL (event schema).
  const prisma = new PrismaClient();
  await prisma.$connect();

  // 4. Connect Valkey cache + rules.updated pub/sub subscriber.
  const valkey = createValkeyStore(config.VALKEY_URL, logger);
  await valkey.connect();

  // 5. Build downward gRPC clients (identity, group, call), auth verifier, and rules client.
  const identityClient = createIdentityClient({
    address: config.IDENTITY_GRPC_ADDR,
    tlsEnabled: config.GRPC_TLS_ENABLED,
    caFile: config.GRPC_CA_FILE,
  });
  const groupClient = createGroupClient({
    address: config.GROUP_GRPC_ADDR,
    tlsEnabled: config.GRPC_TLS_ENABLED,
    caFile: config.GRPC_CA_FILE,
  });
  const callClient = createCallClient({
    address: config.CALL_GRPC_ADDR,
    tlsEnabled: config.GRPC_TLS_ENABLED,
    caFile: config.GRPC_CA_FILE,
  });

  const auth = createAuthVerifier({
    jwksUrl: config.IDENTITY_JWKS_URL,
    allowTestKey: config.AUTH_ALLOW_TEST_KEY,
    keyStore: valkey.keyStore,
  });
  await auth.warmup().catch(() => {
    logger.warn(
      { event: 'identity_keys_unavailable' },
      'Identity JWKS warmup failed; will retry on demand',
    );
  });

  const rules = createRulesClient({
    cacheStore: valkey.rulesCacheStore,
    fetchEffectiveRules: (userId, authorization) =>
      identityClient.getEffectiveRules(userId, { authorization: authorization ?? '' }),
  });
  const unsubscribeRules = valkey.onRulesUpdated(() => rules.invalidate());

  // Wire repositories -> BullMQ reminders -> service.
  const eventRepo = createEventRepository(prisma);
  const rsvpRepo = createRsvpRepository(prisma);
  const reminderRepo = createReminderRepository(prisma);

  const reminders = createEventReminderSystem({
    valkeyUrl: config.VALKEY_URL,
    eventRepo,
    reminderRepo,
    groupClient,
    logger,
  });

  const eventService = createEventService({
    eventRepo,
    rsvpRepo,
    reminderRepo,
    groupClient,
    callClient,
    reminders,
    rules,
  });

  // 6. Start Express HTTP server (port 4004).
  const app = createApp({
    serviceName: config.SERVICE_NAME,
    logger,
    auth,
    eventService,
  });

  const httpServer = await new Promise<Server>((resolve, reject) => {
    const server = app.listen(config.HTTP_PORT, '0.0.0.0', () => resolve(server));
    server.once('error', reject);
  });
  logger.info({ event: 'http_started', port: config.HTTP_PORT }, 'HTTP server listening');

  // 7. Start gRPC server (port 5004 — standard health check only in v1).
  const grpcServer = buildEventGrpcServer({
    serviceName: config.SERVICE_NAME,
    tlsEnabled: config.GRPC_TLS_ENABLED,
    keyFile: config.GRPC_KEY_FILE,
    certFile: config.GRPC_CERT_FILE,
    caFile: config.GRPC_CA_FILE,
  });
  const grpcPort = await grpcServer.listen(config.GRPC_PORT, '0.0.0.0');
  logger.info({ event: 'grpc_started', port: grpcPort }, 'gRPC server listening');

  let stopping = false;
  async function shutdown(exitCode = 0) {
    if (stopping) return;
    stopping = true;
    const forceTimer = setTimeout(() => process.exit(1), 10_000).unref();
    unsubscribeRules();
    await grpcServer.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await reminders.close();
    await rules.close();
    callClient.close();
    groupClient.close();
    identityClient.close();
    await valkey.close();
    await prisma.$disconnect();
    clearTimeout(forceTimer);
    process.exitCode = exitCode;
  }

  process.once('SIGTERM', () => void shutdown(0));
  process.once('SIGINT', () => void shutdown(0));
}

bootstrap().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      level: 'error',
      service: 'event',
      event: 'startup_failed',
      message: error instanceof Error ? error.message : 'Unknown error',
    }),
  );
  process.exit(1);
});
