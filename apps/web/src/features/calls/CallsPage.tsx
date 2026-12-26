import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useCallApi } from './context.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { useIdentityApi } from '../identity/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { Icon } from '../../ui/Icon.tsx';

export function CallsPage() {
  const { id = '' } = useParams(),
    api = useCallApi(),
    groups = useGroupApi(),
    identity = useIdentityApi(),
    navigate = useNavigate(),
    client = useQueryClient();
  const [video, setVideo] = useState(true);
  const userId = groups.getCurrentUser().id;
  const members = useQuery({
    queryKey: ['members', id, userId],
    queryFn: () => groups.listMembers(id, undefined, 100),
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
    mutationFn: () => api.start(id, video),
    onSuccess: (call) => {
      void client.invalidateQueries({ queryKey: key });
      navigate(`/groups/${id}/calls/${call.callId}?video=${call.videoEnabled ? '1' : '0'}`, {
        state: { autoJoin: true },
      });
    },
  });
  return (
    <section className="kg-page km-page cr-lobby">
      <Link to={`/groups/${id}`}>← Group chat</Link>
      <p className="km-eyebrow">Stay connected</p>
      <h1>Group calls</h1>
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
            onClick={() => start.mutate()}
          >
            {start.isPending ? 'Starting…' : 'Start call'}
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
          .flatMap((p) => p.items)
          .map((c) => (
            <article className="km-ledger-row" key={c.id}>
              <div className="kg-row-between">
                <div>
                  <h3>
                    {c.videoEnabled ? 'Video call' : 'Audio call'}{' '}
                    <span className="kg-badge">{c.status}</span>
                  </h3>
                  <p>
                    {new Date(c.createdAt).toLocaleString()} · {c.participants.length} attendance
                    sessions
                  </p>
                </div>
                {c.status !== 'ENDED' && (
                  <Link
                    className="kg-btn kg-btn-primary"
                    to={`/groups/${id}/calls/${c.id}?video=${c.videoEnabled ? '1' : '0'}`}
                    state={{ autoJoin: true }}
                  >
                    Join call
                  </Link>
                )}
              </div>
              {c.endedAt && (
                <p className="kg-muted">Ended {new Date(c.endedAt).toLocaleString()}</p>
              )}
              <details>
                <summary>Attendance</summary>
                {!c.participants.length && <p>No attendance recorded.</p>}
                {c.participants.map((p) => (
                  <p key={p.id}>
                    {groups.getUserName(p.userId)} · Joined{' '}
                    {new Date(p.joinedAt).toLocaleTimeString()} ·{' '}
                    {p.leftAt
                      ? `Left ${new Date(p.leftAt).toLocaleTimeString()}`
                      : c.status === 'ENDED'
                        ? 'Session closed'
                        : 'In call'}
                  </p>
                ))}
              </details>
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
