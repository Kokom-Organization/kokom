import webpush from 'web-push';
import { Router } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '#prisma';
import type { AuthVerifier } from '@kokom/auth-verify';
import { notifyNative } from './native-push.ts';
import { AppError } from '../adapters/common.ts';

export function allowedPushEndpoint(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.hash &&
      (['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(
        u.hostname,
      ) ||
        u.hostname.endsWith('.notify.windows.com') ||
        u.hostname.endsWith('.push.apple.com'))
    );
  } catch {
    return false;
  }
}
export function createPushService(db: PrismaClient, subject = 'mailto:admin@kokom.local') {
  let keys: Promise<{ publicKey: string; privateKey: string }> | undefined;
  function pair() {
    keys ??= (async () => {
      await db.$executeRawUnsafe(
        'INSERT INTO secure_push_keys(id,pair) VALUES(true,$1::jsonb) ON CONFLICT DO NOTHING',
        JSON.stringify(webpush.generateVAPIDKeys()),
      );
      const rows = await db.$queryRawUnsafe<
        Array<{ pair: { publicKey: string; privateKey: string } }>
      >('SELECT pair FROM secure_push_keys WHERE id=true');
      return rows[0].pair;
    })().catch((error) => {
      keys = undefined;
      throw error;
    });
    return keys;
  }
  return {
    async notify(users: string[], url: string) {
      if (!users.length) return;
      void notifyNative(db, users, url).catch(() => {});
      const vapid = await pair();
      const subscriptions = await db.$queryRawUnsafe<
        Array<{ endpoint: string; keys: webpush.PushSubscription['keys'] }>
      >(
        'SELECT endpoint,keys FROM secure_push_subscriptions WHERE user_id=ANY($1::text[]) LIMIT 500',
        users,
      );
      await Promise.allSettled(
        subscriptions.map(async (sub) => {
          if (!allowedPushEndpoint(sub.endpoint)) return;
          try {
            await webpush.sendNotification(sub, JSON.stringify({ url }), {
              TTL: 300,
              timeout: 5000,
              vapidDetails: { subject, ...vapid },
            });
          } catch (error) {
            if (
              error &&
              typeof error === 'object' &&
              'statusCode' in error &&
              [404, 410].includes(Number(error.statusCode))
            )
              await db.$executeRawUnsafe(
                'DELETE FROM secure_push_subscriptions WHERE endpoint=$1',
                sub.endpoint,
              );
          }
        }),
      );
    },
    routes(auth: AuthVerifier) {
      const router = Router();
      router.use('/api/secure/push', auth.requireAuth());
      router.post('/api/secure/push/native', async (req, res) => {
        if (!process.env.FIREBASE_PROJECT_ID)
          throw new AppError(
            'FEATURE_DISABLED',
            'Android push is not configured on M2. Set up the Firebase project before enabling it.',
          );
        const token = z
          .string()
          .min(20)
          .max(4096)
          .regex(/^[\w:.-]+$/)
          .parse(req.body.token);
        await db.$executeRawUnsafe(
          'INSERT INTO secure_native_push(token,user_id) VALUES($1,$2) ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id,updated_at=now()',
          token,
          req.user!.id,
        );
        res.status(204).end();
      });
      router.delete('/api/secure/push/native', async (req, res) => {
        const token = z.string().max(4096).parse(req.body.token);
        await db.$executeRawUnsafe(
          'DELETE FROM secure_native_push WHERE token=$1 AND user_id=$2',
          token,
          req.user!.id,
        );
        res.status(204).end();
      });
      router.get('/api/secure/push', async (_req, res) => {
        res.json({ publicKey: (await pair()).publicKey });
      });
      router.post('/api/secure/push', async (req, res) => {
        const body = z
          .object({
            endpoint: z.string().max(2048).refine(allowedPushEndpoint),
            keys: z.object({
              p256dh: z.string().regex(/^[\w-]{87}$/),
              auth: z.string().regex(/^[\w-]{22}$/),
            }),
            expirationTime: z.number().nullable().optional(),
          })
          .parse(req.body);
        await db.$executeRawUnsafe(
          'INSERT INTO secure_push_subscriptions(endpoint,user_id,keys) VALUES($1,$2,$3::jsonb) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,keys=excluded.keys,updated_at=now()',
          body.endpoint,
          req.user!.id,
          JSON.stringify(body.keys),
        );
        res.status(204).end();
      });
      router.delete('/api/secure/push', async (req, res) => {
        const endpoint = z.string().max(2048).parse(req.body.endpoint);
        await db.$executeRawUnsafe(
          'DELETE FROM secure_push_subscriptions WHERE endpoint=$1 AND user_id=$2',
          endpoint,
          req.user!.id,
        );
        res.status(204).end();
      });
      return router;
    },
  };
}
export type PushService = ReturnType<typeof createPushService>;
