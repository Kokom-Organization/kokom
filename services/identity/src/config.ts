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
  SERVICE_NAME: z.literal('identity').default('identity'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  HTTP_PORT: port.default('4001'),
  GRPC_PORT: port.default('5001'),
  GRPC_TLS_ENABLED: booleanString,
  GRPC_KEY_FILE: optionalNonEmptyString,
  GRPC_CERT_FILE: optionalNonEmptyString,
  KEY_DIR: z.string().trim().min(1).default('./keys'),
  DATABASE_URL: optionalNonEmptyString,
  VALKEY_URL: z.string().trim().min(1).default('redis://127.0.0.1:6379'),
  AUTH_ALLOW_TEST_KEY: booleanString,
  ACCESS_TOKEN_TTL: z
    .string()
    .trim()
    .regex(/^\d+[smhd]$/, 'Expected TTL like 15m or 1h')
    .default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(365))
    .default('7'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const fields = result.error.issues.map(({ path }) => path.join('.')).join(', ');
    throw new Error(`Invalid or unsupported Identity configuration: ${fields}`);
  }
  const config = result.data;
  if (config.NODE_ENV === 'production') {
    if (!config.GRPC_TLS_ENABLED || config.AUTH_ALLOW_TEST_KEY) {
      throw new Error(
        'Invalid or unsupported Identity configuration: production requires GRPC_TLS_ENABLED=true and AUTH_ALLOW_TEST_KEY=false',
      );
    }
    if (!config.DATABASE_URL) {
      throw new Error(
        'Invalid or unsupported Identity configuration: production requires DATABASE_URL',
      );
    }
  }
  if (config.GRPC_TLS_ENABLED && (!config.GRPC_KEY_FILE || !config.GRPC_CERT_FILE)) {
    throw new Error(
      'Invalid or unsupported Identity configuration: GRPC_KEY_FILE, GRPC_CERT_FILE required when GRPC_TLS_ENABLED=true',
    );
  }
  return config;
}
