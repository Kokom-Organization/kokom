import type { RequestHandler } from 'express';
import { z } from 'zod';
import { parsePagination } from '../../adapters/common.ts';
import type { EventService } from '../../services/event.service.ts';

const idParamSchema = z.object({ id: z.string().uuid() });

const createEventBodySchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(2000).optional(),
  place: z.string().max(200).optional(),
  startsAt: z.string().datetime(),
  remindAt: z.string().datetime().optional(),
});

const updateEventBodySchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(2000).nullable().optional(),
  place: z.string().max(200).nullable().optional(),
  startsAt: z.string().datetime().optional(),
});

const rsvpBodySchema = z.object({
  status: z.enum(['YES', 'NO', 'MAYBE']),
});

const rsvpStatusQuerySchema = z.enum(['YES', 'NO', 'MAYBE']).optional();

const callBodySchema = z.object({
  video: z.boolean().optional(),
});

export function createEventController(eventService: EventService) {
  const createEvent: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = createEventBodySchema.parse(request.body);
        const event = await eventService.createEvent(
          request.user!,
          id,
          {
            title: body.title,
            description: body.description,
            place: body.place,
            startsAt: new Date(body.startsAt),
            ...(body.remindAt ? { remindAt: new Date(body.remindAt) } : {}),
          },
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.status(201).json(event);
      } catch (error) {
        next(error);
      }
    })();
  };

  const listGroupEvents: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const page = parsePagination(request.query as Record<string, unknown>);
        const result = await eventService.listGroupEvents(
          request.user!,
          id,
          page,
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const getEvent: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const event = await eventService.getEvent(
          request.user!,
          id,
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.json(event);
      } catch (error) {
        next(error);
      }
    })();
  };

  const updateEvent: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = updateEventBodySchema.parse(request.body);
        const event = await eventService.updateEvent(
          request.user!,
          id,
          {
            ...(body.title !== undefined ? { title: body.title } : {}),
            ...(body.description !== undefined ? { description: body.description } : {}),
            ...(body.place !== undefined ? { place: body.place } : {}),
            ...(body.startsAt !== undefined ? { startsAt: new Date(body.startsAt) } : {}),
          },
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.json(event);
      } catch (error) {
        next(error);
      }
    })();
  };

  const cancelEvent: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const event = await eventService.cancelEvent(
          request.user!,
          id,
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.json(event);
      } catch (error) {
        next(error);
      }
    })();
  };

  const putRsvp: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = rsvpBodySchema.parse(request.body);
        const rsvp = await eventService.putRsvp(
          request.user!,
          id,
          body.status,
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.json(rsvp);
      } catch (error) {
        next(error);
      }
    })();
  };

  const listRsvps: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const page = parsePagination(request.query as Record<string, unknown>);
        const status = rsvpStatusQuerySchema.parse(request.query.status);
        const result = await eventService.listRsvps(
          request.user!,
          id,
          page,
          status,
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const callGroupForEvent: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = callBodySchema.parse(request.body ?? {});
        const result = await eventService.callGroupForEvent(
          request.user!,
          id,
          body.video ?? false,
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.status(201).json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  return {
    createEvent,
    listGroupEvents,
    getEvent,
    updateEvent,
    cancelEvent,
    putRsvp,
    listRsvps,
    callGroupForEvent,
  };
}
