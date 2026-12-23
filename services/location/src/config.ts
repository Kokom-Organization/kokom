import { z } from 'zod';

const port = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(65535));
const booleanString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .default('false');
const optionalNonEmptyString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

const envSchema = z.object({
  SERVICE_NAME: z.literal('location').default('location'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HTTP_PORT: port.default('4002'),
  GRPC_PORT: port.default('5002'),
  GRPC_TLS_ENABLED: booleanString,
  GRPC_KEY_FILE: optionalNonEmptyString,
  GRPC_CERT_FILE: optionalNonEmptyString,
  GRPC_CA_FILE: optionalNonEmptyString,
  AUTH_ALLOW_TEST_KEY: booleanString,
  DATABASE_URL: optionalNonEmptyString,
  VALKEY_URL: z.string().trim().min(1).default('redis://127.0.0.1:6379'),
  IDENTITY_JWKS_URL: z.string().trim().url().default('http://127.0.0.1:4001/.well-known/jwks.json'),
  IDENTITY_GRPC_ADDR: z.string().trim().min(1).default('127.0.0.1:5001'),
  GROUP_GRPC_ADDR: z.string().trim().min(1).default('127.0.0.1:5003'),
  POSITION_THROTTLE_MS: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(0).max(60000))
    .default('1000'),
  CLEANUP_INTERVAL_MS: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1000).max(300000))
    .default('60000'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map(({ path }) => path.join('.')).join(', ');
    throw new Error(`Invalid or unsupported Location configuration: ${fields}`);
  }
  const config = result.data;
  if (config.NODE_ENV === 'production') {
    if (!config.GRPC_TLS_ENABLED || config.AUTH_ALLOW_TEST_KEY) {
      throw new Error(
        'Invalid or unsupported Location configuration: production requires GRPC_TLS_ENABLED=true and AUTH_ALLOW_TEST_KEY=false',
      );
    }
    if (!config.DATABASE_URL) {
      throw new Error(
        'Invalid or unsupported Location configuration: production requires DATABASE_URL',
      );
    }
  }
  if (config.GRPC_TLS_ENABLED && (!config.GRPC_KEY_FILE || !config.GRPC_CERT_FILE)) {
    throw new Error(
      'Invalid or unsupported Location configuration: GRPC_KEY_FILE, GRPC_CERT_FILE required when GRPC_TLS_ENABLED=true',
    );
  }
  return config;
}
