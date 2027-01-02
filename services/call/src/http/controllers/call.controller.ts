import { z } from 'zod';
import { AppError, parsePagination } from '@kokom/common';
import type { Request, Response } from 'express';
import type { CallService, Actor } from '../../services/call.service.ts';
import type { Media } from '../../clients/livekit.ts';
export const uuid = z.string().uuid();
export const startInput = z.object({
  groupId: uuid,
  initiatorId: uuid,
  eventId: uuid.optional(),
  video: z.boolean().default(false),
});
export function createCallController(service: CallService, media: Media) {
  const actor = (response: Response) => response.locals.actor as Actor;
  return {
    async get(request: Request, response: Response) {
      response.json(await service.get(uuid.parse(request.params.id), actor(response)));
    },
    async start(request: Request, response: Response) {
      const body = z
        .object({ video: z.boolean().default(false), eventId: uuid.optional() })
        .parse(request.body ?? {});
      response.status(201).json(
        await service.start(
          startInput.parse({
            ...body,
            groupId: request.params.id,
            initiatorId: actor(response).id,
          }),
          actor(response),
        ),
      );
    },
    async token(request: Request, response: Response) {
      response.json(await service.token(uuid.parse(request.params.id), actor(response)));
    },
    async leave(request: Request, response: Response) {
      await service.leave(uuid.parse(request.params.id), actor(response));
      response.status(204).end();
    },
    async end(request: Request, response: Response) {
      await service.end(uuid.parse(request.params.id), actor(response));
      response.status(204).end();
    },
    async history(request: Request, response: Response) {
      response.json(
        await service.history(
          uuid.parse(request.params.id),
          actor(response),
          parsePagination(request.query),
        ),
      );
    },
    async webhook(request: Request, response: Response) {
      let event;
      try {
        event = await media.receive(String(request.body), request.get('authorization'));
      } catch {
        throw new AppError('UNAUTHORIZED', 'Invalid LiveKit webhook signature');
      }
      if (!event.id || !event.room?.name || !event.room.sid)
        throw new AppError('VALIDATION_FAILED', 'Webhook ID and room required');
      const at = new Date(Number(event.createdAt) * 1000);
      if (!Number.isFinite(at.getTime()) || at.getTime() <= 0)
        throw new AppError('VALIDATION_FAILED', 'Invalid webhook timestamp');
      const joined = Number(event.participant?.joinedAt ?? 0);
      await service.webhook({
        id: event.id,
        event: event.event,
        roomName: event.room.name,
        roomSid: event.room.sid,
        at,
        userId: event.participant?.identity,
        sessionSid: event.participant?.sid,
        ...(joined > 0 ? { joinedAt: new Date(Math.min(joined * 1000, at.getTime())) } : {}),
      });
      response.status(204).end();
    },
  };
}
