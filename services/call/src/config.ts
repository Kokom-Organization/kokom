import { z } from 'zod';
const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((s) => s === 'true');
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HTTP_PORT: z.coerce.number().int().min(1).max(65535).default(4006),
  GRPC_PORT: z.coerce.number().int().min(1).max(65535).default(5006),
  DATABASE_URL: z.string().min(1),
  VALKEY_URL: z.string().url(),
  IDENTITY_JWKS_URL: z.string().url().default('http://127.0.0.1:4001/.well-known/jwks.json'),
  IDENTITY_GRPC_ADDR: z.string().default('127.0.0.1:5001'),
  GROUP_GRPC_ADDR: z.string().default('127.0.0.1:5003'),
  GRPC_TLS_ENABLED: flag,
  AUTH_ALLOW_TEST_KEY: flag,
  GRPC_CA_FILE: z.string().optional(),
  GRPC_KEY_FILE: z.string().optional(),
  GRPC_CERT_FILE: z.string().optional(),
  LIVEKIT_URL: z.string().url(),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(32),
  LIVEKIT_PUBLIC_URL: z.string().url().optional(),
});
export type Config = z.infer<typeof schema>;
export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(env);
  if (!parsed.success)
    throw new Error(
      'Invalid Call configuration: ' + parsed.error.issues.map((e) => e.path.join('.')).join(', '),
    );
  const config = parsed.data;
  if (
    config.GRPC_TLS_ENABLED &&
    (!config.GRPC_KEY_FILE || !config.GRPC_CERT_FILE || !config.GRPC_CA_FILE)
  )
    throw new Error('gRPC TLS requires CA, key and certificate files');
  if (
    config.NODE_ENV === 'production' &&
    (!config.GRPC_TLS_ENABLED ||
      config.AUTH_ALLOW_TEST_KEY ||
      !config.IDENTITY_JWKS_URL.startsWith('https://') ||
      !config.LIVEKIT_URL.startsWith('https://') ||
      !config.LIVEKIT_PUBLIC_URL?.startsWith('wss://'))
  )
    throw new Error('Production requires TLS, secure LiveKit URLs and no test keys');
  return config;
}
