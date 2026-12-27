import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', ''])
  .optional()
  .transform((value) => value === 'true');

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const optionalNonEmpty = (fallback: string) =>
  z.preprocess(emptyToUndefined, z.string().min(1).default(fallback));

const optionalHttpUrl = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .url()
    .refine(
      (value) => value.startsWith('http://') || value.startsWith('https://'),
      'URL must use http or https',
    )
    .optional(),
);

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
  EXPENSE_HTTP_URL: z.preprocess(emptyToUndefined, z.string().url().default('http://expense:4005')),
  EVENT_HTTP_URL: z.preprocess(emptyToUndefined, z.string().url().default('http://event:4004')),
  // Canonical v0.4 photo storage env vars (Floci locally, AWS S3 + IAM in production).
  AWS_ENDPOINT_URL: optionalHttpUrl,
  AWS_REGION: optionalNonEmpty('us-east-1'),
  AWS_ACCESS_KEY_ID: z.preprocess(emptyToUndefined, z.string().optional()),
  AWS_SECRET_ACCESS_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  S3_BUCKET: z.preprocess(emptyToUndefined, z.string().optional()),
  // Deprecated v0.3 aliases kept only until shared docker-compose.yml migrates to AWS_*/S3_BUCKET.
  MINIO_ENDPOINT: optionalHttpUrl,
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

export function resolveStorageConfig(config: AppConfig) {
  return {
    endpoint: config.AWS_ENDPOINT_URL ?? config.MINIO_ENDPOINT,
    region: config.AWS_REGION,
    accessKey: config.AWS_ACCESS_KEY_ID ?? config.MINIO_ACCESS_KEY,
    secretKey: config.AWS_SECRET_ACCESS_KEY ?? config.MINIO_SECRET_KEY,
    bucket: config.S3_BUCKET ?? config.MINIO_BUCKET,
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration: ${issues.join('; ')}`);
  }
  const config = parsed.data;
  const storage = resolveStorageConfig(config);
  if (Boolean(storage.accessKey) !== Boolean(storage.secretKey)) {
    throw new Error(
      'Invalid environment configuration: AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be set together, or both omitted for IAM roles',
    );
  }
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
    if (storage.endpoint && new URL(storage.endpoint).hostname.toLowerCase().includes('floci')) {
      throw new Error(
        'Production forbids Floci endpoint; omit AWS_ENDPOINT_URL to use real AWS S3',
      );
    }
  }
  return config;
}
