import type { AuthenticatedUser, AuthVerifier } from '@kokom/auth-verify';
import { wrapUnaryHandler, type VerifiedActor } from '@kokom/grpc';
import { AppError } from '../../adapters/common.ts';
import type { GroupService } from '../../services/group.service.ts';
import type { NotificationService } from '../../services/notification.service.ts';

function toAuthenticatedActor(actor: VerifiedActor | undefined): {
  user: AuthenticatedUser;
  authorization: string;
} {
  if (!actor) {
    throw new AppError('UNAUTHORIZED', 'Authentication required');
  }
  const role = actor.role === 'ADMIN' ? 'ADMIN' : 'USER';
  return {
    user: {
      id: actor.id,
      role,
      region: actor.region ?? null,
      organization: actor.organization ?? null,
    },
    authorization: actor.authorization,
  };
}

export function createGroupGrpcHandlers(deps: {
  groupService: GroupService;
  notificationService: NotificationService;
  auth: Pick<AuthVerifier, 'createGrpcTokenVerifier'>;
}) {
  const verifyToken = deps.auth.createGrpcTokenVerifier();

  return {
    isMember: wrapUnaryHandler<
      { groupId: string; userId: string },
      { isMember: boolean; role: string }
    >(
      async (request) => {
        if (!request.groupId || !request.userId) {
          throw new AppError('VALIDATION_FAILED', 'groupId and userId are required');
        }
        return deps.groupService.isMember(request.groupId, request.userId);
      },
      { verifyToken },
    ),

    listMembers: wrapUnaryHandler<
      { groupId: string },
      { members: Array<{ userId: string; role: string }> }
    >(
      async (request, context) => {
        if (!request.groupId) {
          throw new AppError('VALIDATION_FAILED', 'groupId is required');
        }
        const { user } = toAuthenticatedActor(context.actor);
        return deps.groupService.listGroupMembersForRpc(request.groupId, user.id);
      },
      { verifyToken },
    ),

    notifyMembers: wrapUnaryHandler<
      { groupId: string; title: string; body: string; excludeUserIds?: string[] },
      { notified: number }
    >(
      async (request, context) => {
        if (!request.groupId || !request.title?.trim() || !request.body?.trim()) {
          throw new AppError('VALIDATION_FAILED', 'groupId, title, and body are required');
        }
        const { user, authorization } = toAuthenticatedActor(context.actor);
        return deps.notificationService.notifyMembers({
          groupId: request.groupId,
          title: request.title.trim(),
          body: request.body.trim(),
          excludeUserIds: request.excludeUserIds ?? [],
          actor: user,
          authorization,
          requestId: context.requestId,
        });
      },
      { verifyToken },
    ),
  };
}
