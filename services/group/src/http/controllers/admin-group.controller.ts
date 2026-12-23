import type { RequestHandler } from 'express';
import { z } from 'zod';
import { parsePagination } from '../../adapters/common.ts';
import type { GroupService } from '../../services/group.service.ts';

const idParamSchema = z.object({ id: z.string().uuid() });

export function createAdminGroupController(groupService: GroupService) {
  const listAllGroups: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const page = parsePagination(request.query as Record<string, unknown>);
        const result = await groupService.listAllGroups(page);
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const disbandGroup: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const group = await groupService.disbandGroup(id);
        response.json(group);
      } catch (error) {
        next(error);
      }
    })();
  };

  return {
    listAllGroups,
    disbandGroup,
  };
}
