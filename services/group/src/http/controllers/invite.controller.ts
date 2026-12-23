import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { InviteService } from '../../services/invite.service.ts';

const groupIdParamSchema = z.object({ id: z.string().uuid() });
const tokenParamSchema = z.object({ token: z.string().min(1).max(256) });

const createInviteBodySchema = z.object({
  email: z.string().email().optional(),
  phone: z.string().trim().min(5).max(32).optional(),
  expiresAt: z.string().datetime(),
  maxUses: z.number().int().min(1).max(1000),
});

export function createInviteController(inviteService: InviteService) {
  const createInvite: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = groupIdParamSchema.parse(request.params);
        const body = createInviteBodySchema.parse(request.body);
        const invite = await inviteService.createInvite(request.user!, id, {
          email: body.email,
          phone: body.phone,
          expiresAt: new Date(body.expiresAt),
          maxUses: body.maxUses,
        });
        response.status(201).json(invite);
      } catch (error) {
        next(error);
      }
    })();
  };

  const previewInvite: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { token } = tokenParamSchema.parse(request.params);
        const invite = await inviteService.previewInvite(token);
        response.json(invite);
      } catch (error) {
        next(error);
      }
    })();
  };

  const acceptInvite: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { token } = tokenParamSchema.parse(request.params);
        const membership = await inviteService.acceptInvite(
          request.user!,
          token,
          request.get('authorization') ?? '',
          String(response.locals.requestId ?? ''),
        );
        response.json(membership);
      } catch (error) {
        next(error);
      }
    })();
  };

  const declineInvite: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { token } = tokenParamSchema.parse(request.params);
        await inviteService.declineInvite(token);
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    })();
  };

  return {
    createInvite,
    previewInvite,
    acceptInvite,
    declineInvite,
  };
}
