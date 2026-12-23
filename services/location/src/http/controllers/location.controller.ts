import type { AuthenticatedRequest } from '@kokom/auth-verify';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import type { LocationService } from '../../services/location.service.ts';

const uuidSchema = z.string().uuid();
const pageQuerySchema = z.object({
  limit: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .default('20'),
  cursor: z.string().uuid().optional(),
});
const startShareSchema = z.object({
  durationMinutes: z.number().int().min(1).max(1440),
});
const positionSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});
const createPinSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  note: z.string().trim().max(500).optional(),
  expiresAt: z.string().datetime({ offset: true }),
});

function getUserId(request: AuthenticatedRequest): string {
  if (!request.user) throw new AppError('UNAUTHORIZED', 'Authentication required');
  return request.user.id;
}

export function createLocationController(service: LocationService) {
  const startSharing: RequestHandler = async (request, response) => {
    const groupId = uuidSchema.parse(request.params.id);
    const body = startShareSchema.parse(request.body);
    const result = await service.startSharing({
      groupId,
      userId: getUserId(request as AuthenticatedRequest),
      durationMinutes: body.durationMinutes,
      authorization: request.get('authorization'),
      requestId: response.locals.requestId as string | undefined,
    });
    response.status(200).json(result);
  };

  const stopSharing: RequestHandler = async (request, response) => {
    const groupId = uuidSchema.parse(request.params.id);
    await service.stopSharing({
      groupId,
      userId: getUserId(request as AuthenticatedRequest),
      authorization: request.get('authorization'),
      requestId: response.locals.requestId as string | undefined,
    });
    response.status(204).end();
  };

  const updatePosition: RequestHandler = async (request, response) => {
    const groupId = uuidSchema.parse(request.params.id);
    const body = positionSchema.parse(request.body);
    await service.updatePosition({
      groupId,
      userId: getUserId(request as AuthenticatedRequest),
      lat: body.lat,
      lng: body.lng,
      authorization: request.get('authorization'),
      requestId: response.locals.requestId as string | undefined,
    });
    response.status(204).end();
  };

  const listPositions: RequestHandler = async (request, response) => {
    const groupId = uuidSchema.parse(request.params.id);
    const query = pageQuerySchema.parse(request.query);
    const result = await service.listPositions({
      groupId,
      userId: getUserId(request as AuthenticatedRequest),
      limit: query.limit,
      cursor: query.cursor,
      authorization: request.get('authorization'),
      requestId: response.locals.requestId as string | undefined,
    });
    response.status(200).json(result);
  };

  const createPin: RequestHandler = async (request, response) => {
    const groupId = uuidSchema.parse(request.params.id);
    const body = createPinSchema.parse(request.body);
    const pin = await service.createPin({
      groupId,
      userId: getUserId(request as AuthenticatedRequest),
      lat: body.lat,
      lng: body.lng,
      note: body.note,
      expiresAt: body.expiresAt,
      authorization: request.get('authorization'),
      requestId: response.locals.requestId as string | undefined,
    });
    response.status(201).json(pin);
  };

  const listPins: RequestHandler = async (request, response) => {
    const groupId = uuidSchema.parse(request.params.id);
    const query = pageQuerySchema.parse(request.query);
    const result = await service.listPins({
      groupId,
      userId: getUserId(request as AuthenticatedRequest),
      limit: query.limit,
      cursor: query.cursor,
      authorization: request.get('authorization'),
      requestId: response.locals.requestId as string | undefined,
    });
    response.status(200).json(result);
  };

  const deletePin: RequestHandler = async (request, response) => {
    const pinId = uuidSchema.parse(request.params.id);
    await service.deletePin({
      pinId,
      userId: getUserId(request as AuthenticatedRequest),
      authorization: request.get('authorization'),
      requestId: response.locals.requestId as string | undefined,
    });
    response.status(204).end();
  };

  return {
    startSharing,
    stopSharing,
    updatePosition,
    listPositions,
    createPin,
    listPins,
    deletePin,
  };
}
