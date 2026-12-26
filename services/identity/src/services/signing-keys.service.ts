import { createPrivateKey, createPublicKey, generateKeyPair } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  calculateJwkThumbprint,
  createLocalJWKSet,
  exportJWK,
  exportSPKI,
  jwtVerify,
  SignJWT,
} from 'jose';
import type { JWK, JSONWebKeySet } from 'jose';
import { AppError } from '../http/errors.ts';
import type { AuthenticatedUser, Role } from '../types.ts';

const generate = promisify(generateKeyPair);

export const JWT_ISSUER = 'kokom-identity';

export interface PublicSigningKey {
  kid: string;
  alg: 'RS256';
  pem: string;
}

export interface SigningKeyManager {
  readonly kid: string;
  readonly publicPem: string;
  readonly jwks: JSONWebKeySet;
  readonly keys: PublicSigningKey[];
  signAccessToken(
    user: { id: string; role: Role; region: string | null; organization: string | null },
    ttl?: string,
  ): Promise<string>;
  verifyAccessToken(token: string, allowTestKey?: boolean): Promise<AuthenticatedUser>;
}

async function ensurePrivateKeyPem(keyDir: string): Promise<Buffer> {
  const keyPath = join(keyDir, 'identity-private.pem');
  // Read first so pre-mounted read-only secret directories work without write permissions.
  try {
    return await readFile(keyPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  await mkdir(keyDir, { recursive: true, mode: 0o700 });
  const temporaryDir = await mkdtemp(join(keyDir, '.identity-'));
  try {
    const { privateKey } = await generate('rsa', { modulusLength: 2048 });
    const temporaryKey = join(temporaryDir, 'identity-private.pem');
    await writeFile(temporaryKey, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
      flag: 'wx',
      mode: 0o600,
    });
    // Publish atomically without replacing another startup process's key.
    await link(temporaryKey, keyPath).catch((linkError: NodeJS.ErrnoException) => {
      if (linkError.code !== 'EEXIST') throw linkError;
    });
  } finally {
    await rm(temporaryDir, { recursive: true, force: true });
  }
  return readFile(keyPath);
}

export async function createSigningKeyManager(
  keyDir: string,
  options: { extraPublicKeys?: PublicSigningKey[]; accessTokenTtl?: string } = {},
): Promise<SigningKeyManager> {
  const privatePem = await ensurePrivateKeyPem(keyDir);
  const privateKey: KeyObject = createPrivateKey(privatePem);
  if (
    privateKey.asymmetricKeyType !== 'rsa' ||
    (privateKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
  ) {
    throw new Error('Identity requires an RSA signing key of at least 2048 bits');
  }

  const publicKey = createPublicKey(privateKey);
  const jwk = await exportJWK(publicKey);
  const kid = await calculateJwkThumbprint(jwk);
  const publicPem = await exportSPKI(publicKey);

  const primaryJwk: JWK = { ...jwk, kid, alg: 'RS256', use: 'sig' };
  const jwkList: JWK[] = [primaryJwk];
  const keyList: PublicSigningKey[] = [{ kid, alg: 'RS256', pem: publicPem }];

  // Keep retired public keys published until issued tokens expire.
  for (const extra of options.extraPublicKeys ?? []) {
    if (extra.kid === kid) continue;
    const extraKey = createPublicKey(extra.pem);
    const extraJwk = await exportJWK(extraKey);
    jwkList.push({ ...extraJwk, kid: extra.kid, alg: 'RS256', use: 'sig' });
    keyList.push({ kid: extra.kid, alg: 'RS256', pem: extra.pem });
  }

  const jwks: JSONWebKeySet = { keys: jwkList };
  const localJwks = createLocalJWKSet(jwks);
  const defaultTtl = options.accessTokenTtl ?? '15m';

  return {
    kid,
    publicPem,
    jwks,
    keys: keyList,
    async signAccessToken(user, ttl = defaultTtl) {
      return new SignJWT({
        role: user.role,
        region: user.region ?? '',
        org: user.organization ?? '',
      })
        .setProtectedHeader({ alg: 'RS256', kid })
        .setIssuer(JWT_ISSUER)
        .setSubject(user.id)
        .setIssuedAt()
        .setExpirationTime(ttl)
        .sign(privateKey);
    },
    async verifyAccessToken(token, allowTestKey = false) {
      try {
        const { payload, protectedHeader } = await jwtVerify(token, localJwks, {
          issuer: JWT_ISSUER,
          algorithms: ['RS256'],
          requiredClaims: ['sub', 'exp', 'iat'],
        });
        if (protectedHeader.kid?.startsWith('expense-local-test') && !allowTestKey) {
          throw new Error('Test keys disabled');
        }
        const role = String(payload.role);
        if (!payload.sub || (role !== 'USER' && role !== 'ADMIN')) {
          throw new Error('Invalid claims');
        }
        const region = typeof payload.region === 'string' && payload.region ? payload.region : null;
        const org = typeof payload.org === 'string' && payload.org ? payload.org : null;
        return { id: payload.sub, role, region, organization: org };
      } catch {
        throw new AppError('UNAUTHORIZED', 'Invalid or expired access token');
      }
    },
  };
}

// Preserved helper for public-key-only bootstrap callers and existing tests.
export async function loadPublicKeys(
  keyDir: string,
): Promise<{ jwks: JSONWebKeySet; keys: PublicSigningKey[] }> {
  const manager = await createSigningKeyManager(keyDir);
  return { jwks: manager.jwks, keys: manager.keys };
}
