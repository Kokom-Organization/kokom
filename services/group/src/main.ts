import { readFileSync } from 'node:fs';
import { createExpenseServiceVerifier } from '@kokom/auth-verify';
import { createAuthVerifier } from '@kokom/auth-verify';
import { createRulesClient } from '@kokom/rules';
import { PrismaClient } from '#prisma';
import type { Server } from 'node:http';
import { loadConfig, resolveStorageConfig } from './config.ts';
import { createLogger } from './adapters/common.ts';
import { createValkeyStore } from './cache/valkey.ts';
import { createIdentityClient } from './clients/identity.client.ts';
import { createMailer } from './clients/mailer.ts';
import { createPhotoStorage } from './clients/storage.ts';
import { createGroupRepository } from './repositories/group.repo.ts';
import { createInviteRepository } from './repositories/invite.repo.ts';
import { createNotificationRepository } from './repositories/notification.repo.ts';
import { createPhotoRepository } from './repositories/photo.repo.ts';
import { createGroupService } from './services/group.service.ts';
import { createInviteService } from './services/invite.service.ts';
import { createNotificationService } from './services/notification.service.ts';
import { createPhotoService } from './services/photo.service.ts';
import { createChatRepository } from './repositories/chat.repo.ts';
import { createChatService } from './services/chat.service.ts';
import { createSharedItemResolver } from './clients/shared-items.client.ts';
import { createSecureService } from './services/secure.service.ts';
import { createPushService } from './services/push.service.ts';
import {
  createPhotoThumbnailSystem,
  type PhotoThumbnailDispatcher,
} from './workers/photo-thumbnail.worker.ts';
import { createApp } from './app.ts';
import { buildGroupGrpcServer } from './grpc/server.ts';

// Section 11 start order:
// env -> logger -> Prisma -> Valkey -> public key -> HTTP app -> gRPC server
async function bootstrap() {
  // 1. Validate environment variables.
  const config = loadConfig(process.env);

  // 2. Initialize structured JSON logger.
  const logger = createLogger(config.SERVICE_NAME, config.LOG_LEVEL);

  // 3. Connect Prisma to PostgreSQL (group schema).
  const prisma = new PrismaClient();
  await prisma.$connect();

  // 4. Connect Valkey cache + rules.updated pub/sub subscriber.
  const valkey = createValkeyStore(config.VALKEY_URL, logger);
  await valkey.connect();

  // 5. Build Identity client, @kokom/auth-verify, @kokom/rules, and Mailer.
  const identityClient = createIdentityClient({
    address: config.IDENTITY_GRPC_ADDR,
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
  // Reuse the single Valkey subscriber connection so rules.updated clears both
  // @kokom/rules's L1 memory cache and Valkey rules:eff:* entries immediately.
  const unsubscribeRules = valkey.onRulesUpdated(() => rules.invalidate());

  const mailer = createMailer(
    {
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      from: config.SMTP_FROM,
    },
    logger,
  );

  // Wire repositories -> services.
  const groupRepo = createGroupRepository(prisma);
  const inviteRepo = createInviteRepository(prisma);
  const notificationRepo = createNotificationRepository(prisma);
  const photoRepo = createPhotoRepository(prisma);

  const storage = createPhotoStorage(resolveStorageConfig(config));

  const thumbnails: PhotoThumbnailDispatcher = storage.configured
    ? createPhotoThumbnailSystem({
        valkeyUrl: config.VALKEY_URL,
        storage,
        photoRepo,
        logger,
      })
    : {
        async enqueue() {
          logger.debug(
            { event: 'photo_thumbnail_skipped_no_storage' },
            'Photo storage not configured; skipping thumbnail job enqueue',
          );
        },
        async close() {},
      };

  const directMembers = async (id: string) => {
    const rows = await prisma.$queryRawUnsafe<Array<{ a: string; b: string }>>(
      'SELECT a,b FROM secure_directs WHERE id=$1::uuid',
      id,
    );
    return rows[0] ? [rows[0].a, rows[0].b] : [];
  };
  const groupService = createGroupService({
    groupRepo,
    cache: valkey,
    rules,
    identityClient,
    directMembers,
  });
  const pushService = createPushService(prisma, process.env.VAPID_SUBJECT);
  const notificationService = createNotificationService({
    notificationRepo,
    groupRepo,
    identityClient,
    mailer,
    push: pushService.notify,
    directMembers,
  });
  const inviteService = createInviteService({
    groupRepo,
    inviteRepo,
    identityClient,
    rules,
    mailer,
    notifications: notificationService,
    cache: valkey,
  });
  const photoService = createPhotoService({
    groupRepo,
    photoRepo,
    storage,
    thumbnails,
    rules,
  });
  const chatService = createChatService({
    repo: createChatRepository(prisma),
    groups: groupRepo,
    identity: identityClient,
    photos: photoRepo,
    resolveShared: createSharedItemResolver({
      expenseUrl: config.EXPENSE_HTTP_URL,
      eventUrl: config.EVENT_HTTP_URL,
    }),
  });

  // 6. Start Express HTTP server (port 4003).
  const app = createApp({
    serviceName: config.SERVICE_NAME,
    logger,
    auth,
    groupService,
    inviteService,
    notificationService,
    photoService,
    chatService,
    secureService: createSecureService({
      db: prisma,
      identity: identityClient,
      notify: pushService.notify,
    }),
    pushService,
  });

  const httpServer = await new Promise<Server>((resolve, reject) => {
    const server = app.listen(config.HTTP_PORT, '0.0.0.0', () => resolve(server));
    server.once('error', reject);
  });
  logger.info({ event: 'http_started', port: config.HTTP_PORT }, 'HTTP server listening');

  // 7. Start gRPC server (port 5003).
  const verifyExpenseService = config.EXPENSE_SERVICE_PUBLIC_KEY_FILES
    ? await createExpenseServiceVerifier(
        config.EXPENSE_SERVICE_PUBLIC_KEY_FILES.split(',').map((path) =>
          readFileSync(path.trim(), 'utf8'),
        ),
      )
    : undefined;
  const grpcServer = buildGroupGrpcServer({
    verifyExpenseService,
    serviceName: config.SERVICE_NAME,
    tlsEnabled: config.GRPC_TLS_ENABLED,
    keyFile: config.GRPC_KEY_FILE,
    certFile: config.GRPC_CERT_FILE,
    caFile: config.GRPC_CA_FILE,
    groupService,
    notificationService,
    auth,
  });
  const grpcPort = await grpcServer.listen(config.GRPC_PORT, '0.0.0.0');
  logger.info({ event: 'grpc_started', port: grpcPort }, 'gRPC server listening');

  let stopping = false;
  async function shutdown(exitCode = 0) {
    if (stopping) return;
    stopping = true;
    const forceTimer = setTimeout(() => process.exit(1), 10_000).unref();
    unsubscribeRules();
    chatService.close();
    await grpcServer.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await thumbnails.close();
    storage.close();
    await rules.close();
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
      service: 'group',
      event: 'startup_failed',
      message: error instanceof Error ? error.message : 'Unknown error',
    }),
  );
  process.exit(1);
});
