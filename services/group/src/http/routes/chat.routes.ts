import { Router, raw } from 'express';
import { z } from 'zod';
import type { AuthVerifier } from '@kokom/auth-verify';
import { AppError } from '../../adapters/common.ts';
import {
  MAX_VOICE_BYTES,
  VOICE_MIME_TYPES,
  type ChatService,
} from '../../services/chat.service.ts';

const uuid = z.string().uuid();
export function createChatRoutes(chat: ChatService, auth: AuthVerifier) {
  const router = Router(),
    liveCounts = new Map<string, number>();
  const authenticated = auth.requireAuth();
  router.post('/api/groups/:id/messages/receipts', authenticated, async (request, response) => {
    const input = z
      .object({ ids: z.array(uuid).min(1).max(100), state: z.enum(['delivered', 'read']) })
      .strict()
      .parse(request.body);
    await chat.acknowledge(
      uuid.parse(request.params.id),
      request.user!,
      input.ids,
      input.state === 'read',
    );
    response.status(204).end();
  });
  router.post('/api/groups/chat/previews', authenticated, async (request, response) => {
    const input = z
      .object({ groupIds: z.array(uuid).max(100) })
      .strict()
      .parse(request.body);
    response.json(await chat.previews(request.user!, [...new Set(input.groupIds)]));
  });
  router.get('/api/groups/:id/messages', authenticated, async (request, response) => {
    const groupId = uuid.parse(request.params.id);
    const query = z
      .object({
        before: uuid.optional(),
        limit: z.coerce.number().int().min(1).max(100).default(30),
        kind: z.enum(['TEXT', 'VOICE', 'PHOTO', 'EXPENSE', 'EVENT', 'LOCATION']).optional(),
      })
      .parse(request.query);
    response.json(await chat.list(groupId, request.user!, query.before, query.limit, query.kind));
  });
  router.post('/api/groups/:id/messages', authenticated, async (request, response) => {
    const input = z
      .object({ clientMessageId: uuid, text: z.string().min(1).max(4000) })
      .parse(request.body);
    const result = await chat.text(
      uuid.parse(request.params.id),
      request.user!,
      request.get('authorization')!,
      input,
    );
    response.status(result.replay ? 200 : 201).json(result.message);
  });
  router.post('/api/groups/:id/messages/shared', authenticated, async (request, response) => {
    const input = z
      .object({
        clientMessageId: uuid,
        kind: z.enum(['PHOTO', 'EXPENSE', 'EVENT', 'LOCATION']),
        id: uuid,
      })
      .strict()
      .parse(request.body);
    const result = await chat.shared(
      uuid.parse(request.params.id),
      request.user!,
      request.get('authorization')!,
      input,
    );
    response.status(result.replay ? 200 : 201).json(result.message);
  });
  router.post(
    '/api/groups/:id/messages/voice',
    authenticated,
    async (request, _response, next) => {
      const mime = request.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
      if (!VOICE_MIME_TYPES.has(mime))
        throw new AppError('VALIDATION_FAILED', 'Unsupported voice recording type');
      await chat.authorize(uuid.parse(request.params.id), request.user!.id, true);
      next();
    },
    raw({ type: () => true, limit: MAX_VOICE_BYTES }),
    async (request, response) => {
      const result = await chat.voice(
        uuid.parse(request.params.id),
        request.user!,
        request.get('authorization')!,
        {
          clientMessageId: uuid.parse(request.get('Idempotency-Key')),
          data: Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0),
          mimeType: request.get('content-type')!.split(';')[0].trim().toLowerCase(),
          durationMs: z.coerce
            .number()
            .int()
            .min(1)
            .max(120000)
            .parse(request.get('X-Voice-Duration-Ms')),
        },
      );
      response.status(result.replay ? 200 : 201).json(result.message);
    },
  );
  router.get('/api/groups/:id/messages/stream', authenticated, async (request, response) => {
    const groupId = uuid.parse(request.params.id),
      userId = request.user!.id;
    await chat.authorize(groupId, userId);
    if ((liveCounts.get(userId) ?? 0) >= 4)
      throw new AppError('RATE_LIMITED', 'Too many live chat windows');
    liveCounts.set(userId, (liveCounts.get(userId) ?? 0) + 1);
    response.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'private, no-store',
      'X-Accel-Buffering': 'no',
    });
    response.flushHeaders();
    response.write('data: {"type":"connected"}\n\n');
    let closed = false,
      busy = false,
      latest: string | null | undefined;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      clearTimeout(lifetime);
      unregister();
      const count = (liveCounts.get(userId) ?? 1) - 1;
      if (count > 0) liveCounts.set(userId, count);
      else liveCounts.delete(userId);
      response.end();
    };
    const unregister = chat.registerStream(close);
    const tick = async () => {
      if (closed || busy) return;
      busy = true;
      try {
        await auth.verifyToken(request.get('authorization'));
        await chat.authorize(groupId, userId);
        const id = await chat.latestId(groupId);
        if (closed) return;
        if (id !== latest) {
          latest = id;
          response.write('data: {"type":"refresh"}\n\n');
        } else response.write(': heartbeat\n\n');
      } catch {
        close();
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void tick(), 2000);
    const lifetime = setTimeout(close, 45000);
    response.once('close', close);
    void tick();
  });
  router.get('/api/messages/:id/voice', authenticated, async (request, response) => {
    const audio = await chat.audio(uuid.parse(request.params.id), request.user!);
    response.set({
      'Content-Type': audio.mimeType,
      'Content-Length': String(audio.data.length),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    response.send(audio.data);
  });
  return router;
}
