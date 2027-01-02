import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useCallApi } from './context.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { useIdentityApi } from '../identity/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { useSecureApi } from '../secure/api.tsx';
import { CallHistoryDetails } from './CallHistoryDetails.tsx';
import { CallAttendance } from './CallAttendance.tsx';

export function CallsPage() {
  const { id = '' } = useParams(),
    api = useCallApi(),
    groups = useGroupApi(),
    identity = useIdentityApi(),
    navigate = useNavigate(),
    client = useQueryClient();
  const [video, setVideo] = useState(true);
  const secure = useSecureApi();
  const direct = useLocation().pathname.startsWith('/private/');
  const callBase = `${direct ? '/private' : '/groups'}/${id}`;
  const userId = groups.getCurrentUser().id;
  const group = useQuery({
    queryKey: ['group', id, userId],
    queryFn: () => groups.getGroup(id),
    enabled: Boolean(id) && !direct,
  });
  const members = useQuery({
    queryKey: ['members', id, userId],
    queryFn: async () =>
      direct
        ? {
            items: (await secure.audience(id)).map((p) => ({ userId: p.userId, name: p.name })),
            nextCursor: null,
          }
        : groups.listMembers(id, undefined, 100),
    enabled: Boolean(id),
  });
  const key = ['calls', id, userId];
  const history = useInfiniteQuery({
    queryKey: key,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.history(id, pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 5000,
  });
  const rules = useQuery({
    queryKey: ['identity', 'rules', 'effective'],
    queryFn: () => identity.getEffectiveRules(),
  });
  const start = useMutation({
    mutationFn: (videoEnabled: boolean) => api.start(id, videoEnabled),
    onSuccess: (call) => {
      void client.invalidateQueries({ queryKey: key });
      navigate(`${callBase}/calls/${call.callId}?video=${call.videoEnabled ? '1' : '0'}`, {
        state: { autoJoin: true },
      });
    },
  });
  return (
    <section className="kg-page km-page cr-lobby">
      <Link to={direct ? `/secure/${id}` : `/groups/${id}`}>
        ← {direct ? 'Private chat' : 'Group chat'}
      </Link>
      <p className="km-eyebrow">Stay connected</p>
      <h1>{direct ? 'Private calls' : 'Group calls'}</h1>
      <p className="kg-muted">
        Start a conversation or answer your group. Your microphone turns on when you start or
        answer; your camera stays off until you enable it.
      </p>
      <ErrorBanner error={history.error ?? start.error ?? rules.error ?? members.error} />
      <div className="kg-card cr-start-card">
        <div className="cr-start-icon">
          <Icon name={video ? 'video' : 'call'} size={32} />
        </div>
        <h2>{video ? 'A face-to-face catch-up.' : 'Let’s hear your voice.'}</h2>
        <p>Bring your group together, wherever everyone happens to be.</p>
        <div className="kg-row-between">
          <label className="km-check">
            <input type="checkbox" checked={video} onChange={(e) => setVideo(e.target.checked)} />
            Enable video for this call
          </label>
          <button
            className="kg-btn kg-btn-primary"
            disabled={start.isPending || rules.data?.['feature.calls'] !== true}
            onClick={() => start.mutate(video)}
          >
            {start.isPending ? 'Starting…' : 'Start call'}
          </button>
          <button
            className="kg-btn kg-btn-secondary"
            disabled={start.isPending || rules.data?.['feature.calls'] !== true}
            onClick={() => start.mutate(false)}
          >
            <Icon name="call" size={17} />
            Voice call
          </button>
        </div>
        {rules.data?.['feature.calls'] === false && (
          <p className="kg-alert kg-alert-warn">Calls are disabled by your administrator.</p>
        )}
        {api.preview && (
          <p className="kg-muted">
            Demo mode previews the call flow. Live media is available in real API mode.
          </p>
        )}
      </div>
      <div className="kg-card cr-history-card">
        <h2>Call history</h2>
        {history.isPending && <p role="status">Loading calls…</p>}
        {history.data?.pages[0].items.length === 0 && <p>No calls yet.</p>}
        {history.data?.pages
          .flatMap((page) => page.items)
          .map((call) => (
            <article className="km-ledger-row" key={call.id}>
              <div className="kg-row-between">
                <div>
                  <h3>{direct ? 'Private conversation' : (group.data?.name ?? 'Group call')}</h3>
                  <CallHistoryDetails call={call} />
                  <CallAttendance call={call} direct={direct} />
                </div>
                {call.status !== 'ENDED' && (
                  <Link
                    className="kg-btn kg-btn-primary"
                    to={`${callBase}/calls/${call.id}?video=${call.videoEnabled ? '1' : '0'}`}
                    state={{ autoJoin: true }}
                  >
                    Join call
                  </Link>
                )}
              </div>
            </article>
          ))}
        {history.hasNextPage && (
          <button
            className="kg-btn kg-btn-secondary"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            Load more calls
          </button>
        )}
      </div>
    </section>
  );
}
