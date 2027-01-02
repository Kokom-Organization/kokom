import type { RequestHandler } from 'express';
import { z } from 'zod';
import { isAvatarImage, MAX_AVATAR_LENGTH } from '@kokom/common';
import { parsePagination } from '../../adapters/common.ts';
import type { GroupService } from '../../services/group.service.ts';

const idParamSchema = z.object({ id: z.string().uuid() });
const memberParamSchema = z.object({ id: z.string().uuid(), userId: z.string().uuid() });
const groupNameSchema = z.object({ name: z.string().trim().min(1).max(120) });
const transferOwnershipSchema = z.object({ newOwnerId: z.string().uuid() });

export function createGroupController(groupService: GroupService) {
  const updateProfile: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = z
          .object({
            avatarUrl: z
              .string()
              .max(MAX_AVATAR_LENGTH)
              .refine(isAvatarImage, 'Choose a valid JPEG, PNG or WebP group picture')
              .nullable(),
          })
          .parse(request.body);
        response.json(await groupService.updateProfile(request.user!, id, body.avatarUrl));
      } catch (error) {
        next(error);
      }
    })();
  };
  const createGroup: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const body = groupNameSchema.parse(request.body);
        const group = await groupService.createGroup(
          request.user!,
          body.name,
          request.get('authorization'),
        );
        response.status(201).json(group);
      } catch (error) {
        next(error);
      }
    })();
  };

  const listMyGroups: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const page = parsePagination(request.query as Record<string, unknown>);
        const result = await groupService.listMyGroups(request.user!, page);
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const getGroup: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const group = await groupService.getGroup(request.user!, id);
        response.json(group);
      } catch (error) {
        next(error);
      }
    })();
  };

  const renameGroup: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = groupNameSchema.parse(request.body);
        const group = await groupService.renameGroup(request.user!, id, body.name);
        response.json(group);
      } catch (error) {
        next(error);
      }
    })();
  };

  const listMembers: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const page = parsePagination(request.query as Record<string, unknown>);
        const result = await groupService.listMembers(
          request.user!,
          id,
          page,
          request.get('authorization'),
        );
        response.json(result);
      } catch (error) {
        next(error);
      }
    })();
  };

  const removeMember: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id, userId } = memberParamSchema.parse(request.params);
        await groupService.removeMember(request.user!, id, userId);
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    })();
  };

  const leaveGroup: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        await groupService.leaveGroup(request.user!, id);
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    })();
  };

  const transferOwnership: RequestHandler = (request, response, next) => {
    void (async () => {
      try {
        const { id } = idParamSchema.parse(request.params);
        const body = transferOwnershipSchema.parse(request.body);
        const group = await groupService.transferOwnership(request.user!, id, body.newOwnerId);
        response.json(group);
      } catch (error) {
        next(error);
      }
    })();
  };

  return {
    updateProfile,
    createGroup,
    listMyGroups,
    getGroup,
    renameGroup,
    listMembers,
    removeMember,
    leaveGroup,
    transferOwnership,
  };
}
