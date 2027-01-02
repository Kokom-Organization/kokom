import { Router } from 'express';
import { z } from 'zod';
import type { AuthVerifier } from '@kokom/auth-verify';
import type { SecureService } from '../../services/secure.service.ts';
const uuid = z.string().uuid();
const send = z
  .object({
    clientId: uuid,
    envelope: z
      .object({
        version: z.literal(1),
        recipients: z
          .array(
            z.object({ userId: uuid, fingerprint: z.string().regex(/^[a-f0-9]{40,64}$/) }).strict(),
          )
          .min(1)
          .max(500),
        ciphertext: z.string().min(100).max(131072).startsWith('-----BEGIN PGP MESSAGE-----'),
      })
      .strict(),
    attachment: z
      .string()
      .max(12000000)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/)
      .optional(),
  })
  .strict();
export function createSecureRoutes(service: SecureService, auth: AuthVerifier) {
  const router = Router();
  router.post('/api/secure/background', async (req, res) => {
    const token = z.string().min(40).max(100).parse(req.get('X-Kokom-Outbox'));
    const uid = await service.ticketUser(token);
    const body = z.object({ roomId: uuid, message: send }).strict().parse(req.body);
    const result = await service.send(body.roomId, uid, '', body.message, true);
    res.status(result.replay ? 200 : 201).json(result.message);
  });
  router.use('/api/secure', auth.requireAuth(), async (req, _res, next) => {
    await service.requireActive(req.user!.id, req.get('authorization')!);
    next();
  });
  router.get('/api/secure/passkeys', async (req, res) => {
    res.json({ items: await service.passkeys(req.user!.id) });
  });
  router.post('/api/secure/passkeys', async (req, res) => {
    const body = z
      .object({
        credential: z
          .string()
          .regex(/^[\w-]+$/)
          .min(16)
          .max(1024),
        envelope: z
          .object({
            salt: z.string().max(100),
            iv: z.string().max(100),
            bytes: z.string().max(2048),
            origin: z.string().url().max(2048),
          })
          .strict(),
      })
      .strict()
      .parse(req.body);
    await service.savePasskey(req.user!.id, body.credential, body.envelope);
    res.status(204).end();
  });
  router.delete('/api/secure/passkeys/:credential', async (req, res) => {
    await service.removePasskey(req.user!.id, z.string().max(1024).parse(req.params.credential));
    res.status(204).end();
  });
  router.post('/api/secure/rooms/:room/identities', async (req, res) => {
    const ids = z.array(uuid).max(100).parse(req.body.ids);
    res.json({
      items: await service.historicalKeys(uuid.parse(req.params.room), req.user!.id, ids),
    });
  });
  router.get('/api/secure/identity', async (req, res) => {
    res.json(await service.identity(req.user!.id));
  });
  router.post('/api/secure/identity', async (req, res) => {
    const input = z
      .object({
        publicKey: z.string().min(100).max(65536),
        protectedKey: z.string().min(100).max(65536),
      })
      .strict()
      .parse(req.body);
    res.status(201).json(await service.enroll(req.user!.id, req.get('authorization')!, input));
  });
  router.get('/api/secure/contacts', async (req, res) => {
    res.json({ items: await service.contacts(req.user!.id, req.get('authorization')!) });
  });
  router.get('/api/secure/directs', async (req, res) => {
    res.json({ items: await service.directs(req.user!.id, req.get('authorization')!) });
  });
  router.post('/api/secure/directs', async (req, res) => {
    res
      .status(201)
      .json(
        await service.startDirect(
          req.user!.id,
          uuid.parse(req.body.peer),
          req.get('authorization')!,
        ),
      );
  });
  router.get('/api/secure/rooms/:room/audience', async (req, res) => {
    res.json({
      items: await service.audience(
        uuid.parse(req.params.room),
        req.user!.id,
        req.get('authorization')!,
      ),
    });
  });
  router.get('/api/secure/rooms/:room/messages', async (req, res) => {
    res.json(
      await service.history(
        uuid.parse(req.params.room),
        req.user!.id,
        uuid.optional().parse(req.query.before),
      ),
    );
  });
  router.post('/api/secure/rooms/:room/messages', async (req, res) => {
    const result = await service.send(
      uuid.parse(req.params.room),
      req.user!.id,
      req.get('authorization')!,
      send.parse(req.body),
    );
    res.status(result.replay ? 200 : 201).json(result.message);
  });
  router.post('/api/secure/rooms/:room/read', async (req, res) => {
    await service.read(
      uuid.parse(req.params.room),
      req.user!.id,
      z.array(uuid).max(100).parse(req.body.ids),
    );
    res.status(204).end();
  });
  router.delete('/api/secure/rooms/:room/messages/:id', async (req, res) => {
    const scope = z.enum(['me', 'everyone']).parse(req.query.scope);
    await service.remove(
      uuid.parse(req.params.room),
      uuid.parse(req.params.id),
      req.user!.id,
      scope === 'everyone',
    );
    res.status(204).end();
  });
  router.get('/api/secure/rooms/:room/messages/:id/attachment', async (req, res) => {
    const bytes = await service.attachment(
      uuid.parse(req.params.room),
      uuid.parse(req.params.id),
      req.user!.id,
    );
    res
      .set({
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="encrypted.pgp"',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(bytes);
  });
  router.post('/api/secure/tickets', async (req, res) => {
    res.status(201).json(await service.ticket(req.user!.id, req.get('authorization')!));
  });
  router.delete('/api/secure/tickets', async (req, res) => {
    await service.revoke(req.user!.id);
    res.status(204).end();
  });
  return router;
}
