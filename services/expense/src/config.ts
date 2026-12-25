export function validateConfig(env: NodeJS.ProcessEnv) {
  for (const [name, fallback] of [
    ['HTTP_PORT', '4005'],
    ['GRPC_PORT', '5005'],
  ]) {
    const value = Number(env[name!] ?? fallback);
    if (!Number.isInteger(value) || value < 1 || value > 65535)
      throw new Error(`${name} is invalid`);
  }
  if (env.NODE_ENV !== 'production') return;
  const required = [
    'DATABASE_URL',
    'VALKEY_URL',
    'IDENTITY_JWKS_URL',
    'IDENTITY_GRPC_ADDR',
    'GROUP_GRPC_ADDR',
    'GRPC_CA_FILE',
    'GRPC_KEY_FILE',
    'GRPC_CERT_FILE',
    'EXPENSE_SERVICE_PRIVATE_KEY_FILE',
    'METRICS_TOKEN',
  ];
  for (const name of required)
    if (!env[name]?.trim()) throw new Error(`${name} is required in production`);
  if (env.GRPC_TLS_ENABLED !== 'true' || env.AUTH_ALLOW_TEST_KEY === 'true')
    throw new Error('Production requires gRPC TLS and forbids test keys');
  if (new URL(env.IDENTITY_JWKS_URL!).protocol !== 'https:')
    throw new Error('Production Identity JWKS requires HTTPS');
  if (new URL(env.VALKEY_URL!).protocol !== 'rediss:')
    throw new Error('Production Valkey requires TLS');
  if (env.METRICS_TOKEN!.length < 32)
    throw new Error('METRICS_TOKEN must be at least 32 characters');
}
