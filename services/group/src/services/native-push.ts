import type { PrismaClient } from '#prisma';
export async function notifyNative(db: PrismaClient, users: string[], url: string) {
  if (!process.env.FIREBASE_PROJECT_ID) return;
  const rows = await db.$queryRawUnsafe<Array<{ token: string }>>(
    'SELECT token FROM secure_native_push WHERE user_id=ANY($1::text[]) LIMIT 500',
    users,
  );
  if (!rows.length) return;
  const { getApps, initializeApp, applicationDefault } = await import('firebase-admin/app');
  const { getMessaging } = await import('firebase-admin/messaging');
  const app =
    getApps().find((a) => a.name === 'kokom-push') ??
    initializeApp(
      { credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID },
      'kokom-push',
    );
  const result = await getMessaging(app).sendEachForMulticast({
    tokens: rows.map((r) => r.token),
    data: { url },
    android: { priority: 'high', ttl: 300000 },
  });
  for (let i = 0; i < result.responses.length; i++)
    if (
      [
        'messaging/registration-token-not-registered',
        'messaging/invalid-registration-token',
      ].includes(result.responses[i].error?.code ?? '')
    )
      await db.$executeRawUnsafe('DELETE FROM secure_native_push WHERE token=$1', rows[i].token);
}
