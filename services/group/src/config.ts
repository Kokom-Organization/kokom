import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', ''])
  .optional()
  .transform((value) => value === 'true');

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const optionalNonEmpty = (fallback: string) =>
  z.preprocess(emptyToUndefined, z.string().min(1).default(fallback));

const envSchema = z.object({
  SERVICE_NAME: optionalNonEmpty('group'),
  NODE_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(['development', 'test', 'production']).default('development'),
  ),
  LOG_LEVEL: z.preprocess(
    emptyToUndefined,
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ),
  HTTP_PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65535).default(4003),
  ),
  GRPC_PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65535).default(5003),
  ),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  VALKEY_URL: optionalNonEmpty('redis://127.0.0.1:6379'),
  IDENTITY_GRPC_ADDR: optionalNonEmpty('127.0.0.1:5001'),
  IDENTITY_JWKS_URL: z.preprocess(
    emptyToUndefined,
    z.string().url().default('http://127.0.0.1:4001/.well-known/jwks.json'),
  ),
  GRPC_TLS_ENABLED: booleanString,
  GRPC_CA_FILE: z.preprocess(emptyToUndefined, z.string().optional()),
  GRPC_CERT_FILE: z.preprocess(emptyToUndefined, z.string().optional()),
  GRPC_KEY_FILE: z.preprocess(emptyToUndefined, z.string().optional()),
  AUTH_ALLOW_TEST_KEY: booleanString,
  EXPENSE_SERVICE_PUBLIC_KEY_FILES: z.preprocess(emptyToUndefined, z.string().optional()),
  MINIO_ENDPOINT: z.preprocess(emptyToUndefined, z.string().optional()),
  MINIO_ACCESS_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  MINIO_SECRET_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  MINIO_BUCKET: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_HOST: z.preprocess(emptyToUndefined, z.string().optional()),
  SMTP_PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65535).default(1025),
  ),
  SMTP_FROM: optionalNonEmpty('no-reply@kokom.local'),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration: ${issues.join('; ')}`);
  }
  const config = parsed.data;
  if (config.NODE_ENV === 'production') {
    if (!config.GRPC_TLS_ENABLED) {
      throw new Error('Production requires GRPC_TLS_ENABLED=true');
    }
    if (config.AUTH_ALLOW_TEST_KEY) {
      throw new Error('Production forbids AUTH_ALLOW_TEST_KEY=true');
    }
    if (!config.GRPC_KEY_FILE || !config.GRPC_CERT_FILE) {
      throw new Error('Production requires GRPC_KEY_FILE and GRPC_CERT_FILE');
    }
  }
  return config;
}
