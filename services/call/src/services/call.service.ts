import { AppError, buildPage } from '@kokom/common';
import type { Pagination } from '@kokom/common';
import type { AuthenticatedUser } from '@kokom/auth-verify';
import type { RulesClient } from '@kokom/rules';
import type { CallRepository, RoomEvent } from '../repositories/call.repo.ts';
import type { Media } from '../clients/livekit.ts';
import { isMissing } from '../clients/livekit.ts';
export type Actor = AuthenticatedUser & { authorization: string };
export function createCallService(deps: {
  repo: CallRepository;
  media: Media;
  rules: Pick<RulesClient, 'get'>;
  member: (groupId: string, userId: string, authorization: string) => Promise<void>;
  ring: (groupId: string, userId: string, authorization: string) => Promise<void>;
  names?: (
    userIds: string[],
    authorization: string,
  ) => Promise<Array<{ id: string; name: string }>>;
  serverUrl: string;
  warn: (event: string) => void;
  now?: () => Date;
}) {
  const now = deps.now ?? (() => new Date());
  async function member(groupId: string, actor: Actor) {
    await deps.member(groupId, actor.id, actor.authorization);
  }
  async function enabled(actor: Actor) {
    if (!(await deps.rules.get(actor, 'feature.calls', actor.authorization)))
      throw new AppError('FEATURE_DISABLED', 'Calls are disabled');
  }
  async function find(id: string, actor: Actor) {
    const call = await deps.repo.find(id);
    if (!call) throw new AppError('NOT_FOUND', 'Call not found');
    await member(call.groupId, actor);
    return call;
  }
  async function provision(id: string) {
    return deps.repo.provision(
      id,
      (call) =>
        deps.media.create(
          call.roomName,
          call.maxParticipants,
          Math.max(1, Math.ceil((call.expiresAt.getTime() - now().getTime()) / 1000)),
        ),
      now(),
    );
  }
  async function removeRoom(room: string) {
    try {
      await deps.media.delete(room);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  return {
    async start(
      input: { groupId: string; initiatorId: string; eventId?: string; video: boolean },
      actor: Actor,
    ) {
      if (input.initiatorId !== actor.id)
        throw new AppError('FORBIDDEN', 'Initiator must match the caller');
      await member(input.groupId, actor);
      await enabled(actor);
      const [maxParticipants, durationMinutes] = await Promise.all([
        deps.rules.get(actor, 'call.maxParticipants', actor.authorization),
        deps.rules.get(actor, 'call.maxDurationMinutes', actor.authorization),
      ]);
      if (
        !Number.isInteger(maxParticipants) ||
        maxParticipants < 1 ||
        !Number.isInteger(durationMinutes) ||
        durationMinutes < 1 ||
        durationMinutes > 1440
      )
        throw new AppError('RULE_VIOLATION', 'Invalid call limits');
      const saved = await deps.repo.create(
        { ...input, videoEnabled: input.video, maxParticipants, durationMinutes },
        now(),
      );
      const call = await provision(saved.id);
      try {
        await deps.repo.ring(call.id, () =>
          deps.ring(input.groupId, actor.id, actor.authorization),
        );
      } catch {
        deps.warn('ringing_delivery_failed');
      }
      return {
        callId: call.id,
        roomName: call.roomName,
        status: call.status,
        videoEnabled: call.videoEnabled,
      };
    },
    async token(id: string, actor: Actor) {
      await find(id, actor);
      await enabled(actor);
      await provision(id);
      const max = await deps.rules.get(actor, 'call.maxParticipants', actor.authorization);
      if (!Number.isInteger(max) || max < 1)
        throw new AppError('RULE_VIOLATION', 'Invalid participant limit');
      const result = await deps.repo.admit(id, actor.id, max, now(), (call, seconds) =>
        deps.media.token(call.roomName, actor.id, call.videoEnabled, seconds),
      );
      return {
        token: result.token,
        expiresAt: result.expiresAt,
        callId: id,
        roomName: result.call.roomName,
        serverUrl: deps.serverUrl,
      };
    },
    async leave(id: string, actor: Actor) {
      await find(id, actor);
      await deps.repo.leave(
        id,
        actor.id,
        async (room) => {
          try {
            await deps.media.remove(room, actor.id);
          } catch (error) {
            if (!isMissing(error)) throw error;
          }
        },
        now(),
      );
    },
    async end(id: string, actor: Actor) {
      await find(id, actor);
      await deps.repo.end(id, now());
      // A persisted end is retried by maintenance if LiveKit is temporarily unavailable.
      try {
        await deps.repo.cleanup(id, removeRoom);
      } catch {
        deps.warn('room_cleanup_deferred');
      }
    },
    async history(groupId: string, actor: Actor, page: Pagination) {
      await member(groupId, actor);
      const history = buildPage(await deps.repo.list(groupId, page), page.limit);
      const ids = [
        ...new Set(
          history.items.flatMap((call) => (call.participants ?? []).map((person) => person.userId)),
        ),
      ];
      if (!ids.length || !deps.names) return history;
      let profiles: Array<{ id: string; name: string }> = [];
      try {
        profiles = await deps.names(ids, actor.authorization);
      } catch {
        deps.warn('call_participant_names_unavailable');
      }
      const names = new Map(profiles.map((profile) => [profile.id, profile.name]));
      return {
        ...history,
        items: history.items.map((call) => ({
          ...call,
          participants: call.participants.map((person) => ({
            ...person,
            name: names.get(person.userId) ?? null,
          })),
        })),
      };
    },
    async get(id: string, actor: Actor) {
      await find(id, actor);
      await deps.repo.enforceLifecycle(id, now());
      return deps.repo.details(id);
    },
    webhook: (event: RoomEvent) => deps.repo.webhook(event),
    async maintain() {
      const pending = await deps.repo.pending();
      if (deps.repo.enforceLifecycle) {
        for (const call of pending) {
          try {
            Object.assign(call, await deps.repo.enforceLifecycle(call.id, now()));
          } catch {
            deps.warn('call_lifecycle_retry');
          }
        }
      }
      // Persist all elapsed deadlines before slower media cleanup/reconciliation.
      for (const call of pending)
        if (call.status !== 'ENDED' && call.expiresAt <= now()) {
          try {
            await deps.repo.end(call.id, call.expiresAt);
            call.status = 'ENDED';
          } catch {
            deps.warn('call_deadline_retry');
          }
        }
      let cursor = 0;
      async function work() {
        while (cursor < pending.length) {
          const call = pending[cursor++]!;
          try {
            if (call.status === 'ENDED' || call.expiresAt <= now()) {
              if (call.status !== 'ENDED') await deps.repo.end(call.id, call.expiresAt);
              await deps.repo.cleanup(call.id, removeRoom);
            } else if (call.roomSid) {
              try {
                const participants = await deps.media.participants(call.roomName);
                const active = await deps.repo.activeParticipants(call.id);
                const present = new Set(participants.map((participant) => participant.sid));
                for (const session of active) {
                  if (
                    !present.has(session.sessionSid) &&
                    session.joinedAt.getTime() < now().getTime() - 10000
                  )
                    await deps.repo.webhook({
                      id: `reconcile-left:${session.sessionSid}`,
                      event: 'participant_left',
                      roomName: call.roomName,
                      roomSid: call.roomSid,
                      at: now(),
                      userId: session.userId,
                      sessionSid: session.sessionSid,
                      joinedAt: session.joinedAt,
                    });
                }
                for (const participant of participants) {
                  const joinedAt = new Date(Number(participant.joinedAt) * 1000);
                  await deps.repo.webhook({
                    id: `reconcile-join:${participant.sid}`,
                    event: 'participant_joined',
                    roomName: call.roomName,
                    roomSid: call.roomSid,
                    at: now(),
                    joinedAt,
                    userId: participant.identity,
                    sessionSid: participant.sid,
                  });
                }
              } catch (error) {
                if (!isMissing(error)) throw error;
                await deps.repo.end(call.id, now());
                await deps.repo.cleanup(call.id, removeRoom);
              }
            }
          } catch {
            deps.warn('call_maintenance_retry');
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(10, pending.length) }, () => work()));
    },
  };
}
export type CallService = ReturnType<typeof createCallService>;
