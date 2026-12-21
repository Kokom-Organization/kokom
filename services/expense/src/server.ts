import { PrismaClient } from '@prisma/client';
import * as grpc from '@grpc/grpc-js';
import { HealthImplementation } from 'grpc-health-check';
import { readFileSync } from 'node:fs';
import { createApp } from './app.ts';
import { expenseApi } from './http/expense-api.ts';
import { createAccess } from './integrations/access.ts';
import { createBalanceCache } from './integrations/cache.ts';
import { notificationWorker } from './integrations/notifications.ts';

const db = new PrismaClient();
const valkey = createBalanceCache(process.env.VALKEY_URL ?? 'redis://127.0.0.1:6379');
const integration = createAccess(process.env, valkey.keyStore);
const notifications = notificationWorker(db, integration.access);
const grpcServer = new grpc.Server();
const health = new HealthImplementation({ '': 'NOT_SERVING', expense: 'NOT_SERVING' });
health.addToServer(grpcServer);
let server: ReturnType<ReturnType<typeof createApp>['listen']> | undefined;

function port(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error(name + ' is invalid');
  return value;
}
async function start() {
  await db.$connect();
  await integration.warmup().catch(() => {
    console.warn(
      JSON.stringify({ level: 'warn', service: 'expense', event: 'identity_keys_unavailable' }),
    );
  });
  const tls = process.env.GRPC_TLS_ENABLED === 'true';
  const credentials = tls
    ? grpc.ServerCredentials.createSsl(
        null,
        [
          {
            private_key: readFileSync(process.env.GRPC_KEY_FILE!),
            cert_chain: readFileSync(process.env.GRPC_CERT_FILE!),
          },
        ],
        false,
      )
    : grpc.ServerCredentials.createInsecure();
  await new Promise<void>((resolve, reject) =>
    grpcServer.bindAsync('0.0.0.0:' + port('GRPC_PORT', 5005), credentials, (error) =>
      error ? reject(error) : resolve(),
    ),
  );
  server = createApp(
    undefined,
    expenseApi(db, integration.access, valkey.cache, notifications),
  ).listen(port('HTTP_PORT', 4005), () => {
    health.setStatus('', 'SERVING');
    health.setStatus('expense', 'SERVING');
    console.log(JSON.stringify({ level: 'info', service: 'expense', event: 'started' }));
  });
  server.on('error', () => {
    void shutdown(1);
  });
}
let stopping = false;
async function shutdown(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  health.setStatus('', 'NOT_SERVING');
  health.setStatus('expense', 'NOT_SERVING');
  const timeout = setTimeout(() => process.exit(1), 10000).unref();
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  await new Promise<void>((resolve) => grpcServer.tryShutdown(() => resolve()));
  await notifications.close();
  integration.close();
  await valkey.close();
  await db.$disconnect();
  clearTimeout(timeout);
  process.exitCode = exitCode;
}
process.once('SIGTERM', () => {
  void shutdown();
});
process.once('SIGINT', () => {
  void shutdown();
});
start().catch(() => {
  console.error(JSON.stringify({ level: 'error', service: 'expense', event: 'startup_failed' }));
  void shutdown(1);
});
