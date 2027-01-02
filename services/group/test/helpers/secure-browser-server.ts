// Loopback-only browser-test server. Production always uses M1's JWT verifier.
import express from 'express';
import cors from 'cors';
import { PrismaClient } from '#prisma';
import { createSecureService } from '../../src/services/secure.service.ts';
import { createSecureRoutes } from '../../src/http/routes/secure.routes.ts';
import { AppError, createErrorHandler, createLogger } from '../../src/adapters/common.ts';
import type { AuthVerifier } from '@kokom/auth-verify';
if (process.env.KOKOM_SECURE_BROWSER_TEST !== '1' || !process.env.SECURE_TEST_DATABASE_URL)
  throw new Error('This fixture requires explicit test configuration.');
const db = new PrismaClient({ datasourceUrl: process.env.SECURE_TEST_DATABASE_URL });
const people = [
  ['00000000-0000-4000-8000-000000000001', 'Alice'],
  ['00000000-0000-4000-8000-000000000002', 'Bob'],
];
const profile = (id: string) => {
  const row = people.find((p) => p[0] === id);
  if (!row) throw new AppError('NOT_FOUND', 'Test user not found');
  return {
    id,
    name: row[1],
    status: 'ACTIVE',
    email: '',
    phone: '',
    dateOfBirth: '1995-01-01',
    region: 'IN',
    organization: 'kokom',
    role: 'USER',
  };
};
const service = createSecureService({
  db,
  identity: {
    async getUser(id) {
      return profile(id);
    },
    async getUsers(ids) {
      return ids.map(profile);
    },
  },
});
const auth = {
  requireAuth: () => (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    const uid = req.get('authorization')?.replace(/^Bearer /, '');
    if (!uid || !people.some((p) => p[0] === uid))
      return next(new AppError('UNAUTHORIZED', 'Test bearer required'));
    req.user = { id: uid, role: 'USER', region: 'IN', organization: 'kokom' };
    next();
  },
} as unknown as AuthVerifier;
const app = express();
app.use(cors());
app.use(express.json({ limit: '12mb' }));
app.use(createSecureRoutes(service, auth));
app.use(createErrorHandler(createLogger('secure-browser-test', 'silent')));
const server = app.listen(5190, '127.0.0.1', () => console.log('Secure test API ready on 5190'));
process.on('SIGTERM', () => {
  server.close(() => {
    void db.$disconnect().then(() => process.exit());
  });
});
