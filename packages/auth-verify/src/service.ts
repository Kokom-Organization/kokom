import { importPKCS8, importSPKI, SignJWT, jwtVerify } from 'jose';
import { randomUUID } from 'node:crypto';
import { AuthVerifyError } from './types.ts';

const issuer = 'kokom-expense';
const audience = 'kokom-group:expense-notifications';
const scope = 'expense:notify';

/** A separate service identity, accepted only by the expense notification RPC. */
export async function createExpenseServiceSigner(privatePem: string) {
  const key = await importPKCS8(privatePem, 'RS256');
  return async () =>
    'Bearer ' +
    (await new SignJWT({ scope })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject('expense')
      .setIssuedAt()
      .setExpirationTime('60s')
      .setJti(randomUUID())
      .sign(key));
}

/** Multiple pinned public keys permit overlap during service-key rotation. */
export async function createExpenseServiceVerifier(publicPems: string[]) {
  if (!publicPems.length) throw new Error('Expense service public keys required');
  const keys = await Promise.all(publicPems.map((pem) => importSPKI(pem, 'RS256')));
  return async (authorization?: string) => {
    if (!authorization?.startsWith('Bearer '))
      throw new AuthVerifyError('UNAUTHORIZED', 'Service bearer token required');
    for (const key of keys) {
      try {
        const { payload } = await jwtVerify(authorization.slice(7), key, {
          algorithms: ['RS256'],
          issuer,
          audience,
          subject: 'expense',
          maxTokenAge: '60s',
          requiredClaims: ['exp', 'iat', 'jti'],
        });
        if (
          payload.scope !== scope ||
          !payload.exp ||
          !payload.iat ||
          payload.exp - payload.iat > 60
        )
          throw new Error('Invalid service claims');
        return { id: 'expense', role: 'SERVICE', authorization };
      } catch {
        /* Try the next pinned rotation key. */
      }
    }
    throw new AuthVerifyError('UNAUTHORIZED', 'Invalid or expired service token');
  };
}
