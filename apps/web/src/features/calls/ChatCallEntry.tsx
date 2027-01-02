import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Icon } from '../../ui/Icon.tsx';
import { useCallApi } from './context.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { CallAttendance } from './CallAttendance.tsx';
import { callSummary } from './summary.ts';
import type { Call } from './types.ts';
import './chat-calls.css';

export function useChatCalls(roomId: string, enabled: boolean) {
  const api = useCallApi();
  const groups = useGroupApi();
  return useInfiniteQuery({
    queryKey: ['calls', roomId, groups.getCurrentUser().id],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.history(roomId, pageParam),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 5000,
    staleTime: 0,
    enabled,
  });
}

export function chatTimeline<T extends { id: string; createdAt: string }>(
  messages: T[],
  calls: Call[],
) {
  const entries: Array<
    | { kind: 'message'; id: string; createdAt: string; value: T }
    | { kind: 'call'; id: string; createdAt: string; value: Call }
  > = [
    ...messages.map((value) => ({
      kind: 'message' as const,
      id: `message-${value.id}`,
      createdAt: value.createdAt,
      value,
    })),
    ...[...new Map(calls.map((call) => [call.id, call])).values()].map((value) => ({
      kind: 'call' as const,
      id: `call-${value.id}`,
      createdAt: value.createdAt,
      value,
    })),
  ];
  return entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function ChatCallEntry({ call, direct = false }: { call: Call; direct?: boolean }) {
  const summary = callSummary(call);
  const active = call.status !== 'ENDED' && !call.endedAt;
  const missed = ['NO_ANSWER', 'NOBODY_JOINED'].includes(call.endReason ?? '');
  const title = `${call.videoEnabled ? 'Video' : 'Audio'} call`;
  return (
    <article
      className={`chat-call-entry ${missed ? 'is-missed' : ''}`}
      aria-label={title}
      data-call-id={call.id}
    >
      <div className="chat-call-heading">
        <span className="chat-call-icon">
          <Icon name={call.videoEnabled ? 'video' : 'call'} size={21} />
        </span>
        <div>
          <strong>{title}</strong>
          <p>
            {active
              ? call.answeredAt
                ? 'In progress'
                : 'Calling…'
              : missed
                ? 'No answer'
                : 'Call ended'}
            {' · '}
            {summary.joined} {summary.joined === 1 ? 'person joined' : 'people joined'}
            {!active && !missed && summary.joined > 0 && ` · ${summary.duration}`}
          </p>
        </div>
        <time dateTime={call.createdAt} title={new Date(call.createdAt).toLocaleString()}>
          {new Date(call.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </time>
      </div>
      {active && (
        <Link
          className="chat-call-join"
          to={`${direct ? '/private' : '/groups'}/${call.groupId}/calls/${call.id}?video=${call.videoEnabled ? '1' : '0'}`}
          state={{ autoJoin: true }}
        >
          Join call
        </Link>
      )}
      {summary.joined > 0 && (
        <details className="chat-call-people">
          <summary>Who joined</summary>
          <CallAttendance call={call} direct={direct} />
        </details>
      )}
    </article>
  );
}
