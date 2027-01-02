import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useGroupApi } from '../groups/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { useChatApi } from './api.tsx';
import { SharedPhoto } from './SharedMessage.tsx';
import { VoicePlayer } from './ChatVoicePlayer.tsx';

export function MediaHistoryPage() {
  const { id = '' } = useParams();
  const groups = useGroupApi();
  const user = groups.getCurrentUser();
  const api = useChatApi();
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') === 'VOICE' ? 'VOICE' : 'PHOTO';
  const setKind = (value: 'PHOTO' | 'VOICE') => setParams(value === 'VOICE' ? { kind: value } : {});
  const history = useInfiniteQuery({
    queryKey: ['shared-history', id, kind, user.id],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.list(id, pageParam, kind),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 10000,
  });
  const items = history.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <section className="kg-page chat-media-history">
      <div className="kg-row-between">
        <div>
          <h2>Shared media</h2>
          <p className="kg-muted">Photos and voice notes sent in this group’s chat.</p>
        </div>
        <Link to={`/groups/${id}?attach=photos`} className="kg-btn kg-btn-primary">
          Share in chat
        </Link>
      </div>
      <div className="chat-media-tabs" aria-label="Media type">
        <Link className="kg-btn kg-btn-secondary" to={`/groups/${id}/secure?files=videos`}>
          Encrypted videos
        </Link>
        <Link className="kg-btn kg-btn-secondary" to={`/groups/${id}/secure?files=documents`}>
          Encrypted documents
        </Link>
        {(['PHOTO', 'VOICE'] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={`kg-btn ${kind === value ? 'kg-btn-primary' : 'kg-btn-secondary'}`}
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
          >
            {value === 'PHOTO' ? 'Photos' : 'Voice notes'}
          </button>
        ))}
      </div>
      <ErrorBanner error={history.error} />
      {history.isPending ? (
        <p role="status">Loading shared media...</p>
      ) : !history.error && !items.length ? (
        <div className="kg-empty">
          <h3>{kind === 'PHOTO' ? 'No photos shared yet' : 'No voice notes shared yet'}</h3>
          <p className="kg-muted">
            Send {kind === 'PHOTO' ? 'photos' : 'a voice note'} in chat and find them here later.
          </p>
        </div>
      ) : null}
      <div className={kind === 'PHOTO' ? 'chat-media-grid' : 'chat-audio-history'}>
        {items.map((message) => (
          <article key={message.id} className="chat-media-item">
            {kind === 'PHOTO' ? (
              <SharedPhoto message={message} />
            ) : (
              <VoicePlayer message={message} />
            )}
            <div className="chat-media-meta">
              <b>{message.senderId === user.id ? 'You' : message.senderName}</b>
              <time dateTime={message.createdAt}>
                {new Date(message.createdAt).toLocaleDateString()}
              </time>
            </div>
          </article>
        ))}
      </div>
      {history.hasNextPage && (
        <button
          type="button"
          className="kg-btn kg-btn-secondary kg-mt"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? 'Loading...' : 'Load earlier media'}
        </button>
      )}
      <Link className="kg-link kg-small chat-legacy-album" to={`/groups/${id}/album`}>
        View earlier album photos
      </Link>
    </section>
  );
}
