import { PrismaClient } from '#prisma';
import { createAuthVerifier } from '@kokom/auth-verify';
import { createRulesClient } from '@kokom/rules';
import { createLogger } from '@kokom/common';
import { loadConfig } from './config.ts';
import { createValkeyStore } from './cache/valkey.ts';
import { createDependencies } from './clients/dependencies.ts';
import { createLiveKit } from './clients/livekit.ts';
import { createCallRepository } from './repositories/call.repo.ts';
import { createCallService } from './services/call.service.ts';
import { createApp } from './app.ts';
import { buildCallGrpcServer } from './grpc/server.ts';

async function bootstrap() {
  const config = loadConfig(process.env);
  const logger = createLogger('call', config.LOG_LEVEL);
  const db = new PrismaClient();
  const cache = createValkeyStore(config.VALKEY_URL, logger);
  const clients = createDependencies(config);
  const auth = createAuthVerifier({
    jwksUrl: config.IDENTITY_JWKS_URL,
    allowTestKey: config.AUTH_ALLOW_TEST_KEY,
    keyStore: cache.keyStore,
  });
  const rules = createRulesClient({
    cacheStore: cache.rulesCacheStore,
    fetchEffectiveRules: (id, authorization) => clients.rules(id, authorization ?? ''),
  });
  const unsubscribe = cache.onRulesUpdated(() => rules.invalidate());
  const media = createLiveKit(config);
  const repo = createCallRepository(db);
  const serverUrl = config.LIVEKIT_PUBLIC_URL ?? config.LIVEKIT_URL.replace(/^http/, 'ws');
  const service = createCallService({
    repo,
    media,
    rules,
    member: clients.member,
    ring: clients.ring,
    names: clients.names,
    serverUrl,
    warn: (event) => logger.warn({ event }, event),
  });
  const grpc = buildCallGrpcServer(service, auth, config);
  let stopping = false;
  let work: Promise<void> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let http: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;
  async function ready() {
    if (stopping) return false;
    try {
      await Promise.all([repo.ready(), media.ready(), cache.ready(), auth.warmup()]);
      return !stopping;
    } catch {
      return false;
    }
  }
  async function tick() {
    if (stopping || work) return;
    work = service
      .maintain()
      .catch(() => {
        logger.warn({ event: 'maintenance_failed' }, 'Call maintenance failed');
      })
      .finally(() => {
        work = undefined;
      });
    await work;
    grpc.setServing(await ready());
  }
  async function shutdown() {
    if (stopping) return;
    stopping = true;
    clearInterval(timer);
    grpc.setServing(false);
    const timeout = setTimeout(() => process.exit(1), 10000).unref();
    if (http) await new Promise<void>((resolve) => http!.close(() => resolve()));
    await grpc.close();
    await work;
    unsubscribe();
    await rules.close();
    clients.close();
    await cache.close();
    await db.$disconnect();
    clearTimeout(timeout);
  }
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
  try {
    await db.$connect();
    await cache.connect();
    await auth.warmup();
    await new Promise<void>((resolve, reject) => {
      http = createApp({ service, media, auth, logger, ready }).listen(
        config.HTTP_PORT,
        '0.0.0.0',
        () => resolve(),
      );
      http.once('error', reject);
    });
    http!.headersTimeout = 10000;
    http!.requestTimeout = 15000;
    await grpc.listen(config.GRPC_PORT);
    grpc.setServing(await ready());
    timer = setInterval(() => void tick(), 1000).unref();
    void tick();
    logger.info({ httpPort: config.HTTP_PORT, grpcPort: config.GRPC_PORT }, 'Call service started');
  } catch (error) {
    await shutdown();
    throw error;
  }
}
bootstrap().catch(() => {
  console.error(JSON.stringify({ level: 'error', service: 'call', event: 'startup_failed' }));
  process.exitCode = 1;
});
