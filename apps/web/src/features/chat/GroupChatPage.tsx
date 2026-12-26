import { useCallback, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../groups/context.tsx';
import { useChatApi, messageId, type Draft, type Message } from './api.tsx';
import { VoiceRecorder } from './VoiceRecorder.tsx';

function LocalAudio({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const value = URL.createObjectURL(blob);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [blob]);
  return <audio controls src={url} preload="metadata" />;
}
function VoicePlayer({ message }: { message: Message }) {
  const api = useChatApi();
  const [blob, setBlob] = useState<Blob | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function load() {
    setLoading(true);
    setError('');
    try {
      const data = await api.audio(message.id);
      if (mounted.current) setBlob(data);
    } catch (error) {
      if (mounted.current) setError(error instanceof Error ? error.message : 'Playback failed');
    } finally {
      if (mounted.current) setLoading(false);
    }
  }
  return (
    <div className="chat-voice">
      {blob ? (
        <LocalAudio blob={blob} />
      ) : (
        <button type="button" disabled={loading} onClick={() => void load()}>
          {loading ? 'Loading…' : '▶ Play voice note'} ·{' '}
          {Math.ceil((message.voice?.durationMs ?? 0) / 1000)}s
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
type Pending = { draft: Draft; error?: string; sending: boolean };
export function GroupChatPage() {
  const { id = '' } = useParams();
  return <Chat key={id} id={id} />;
}
function Chat({ id }: { id: string }) {
  const groups = useGroupApi(),
    api = useChatApi(),
    user = groups.getCurrentUser();
  const [text, setText] = useState(''),
    [voice, setVoice] = useState<{ audio: Blob; durationMs: number } | null>(null),
    [pending, setPending] = useState<Pending[]>([]),
    [live, setLive] = useState('Connecting…');
  const bottom = useRef<HTMLDivElement>(null),
    scroller = useRef<HTMLDivElement>(null),
    nearBottom = useRef(true),
    sending = useRef(new Set<string>());
  const group = useQuery({ queryKey: ['group', id, user.id], queryFn: () => groups.getGroup(id) });
  const history = useInfiniteQuery({
    queryKey: ['chat', id, user.id],
    queryFn: ({ pageParam }) => api.list(id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(group.data),
  });
  const refresh = useCallback(() => {
    void history.refetch();
  }, [history.refetch]);
  useEffect(() => {
    if (!group.data) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function connect() {
      if (controller.signal.aborted) return;
      try {
        setLive('Live chat');
        await api.watch(id, refresh, controller.signal);
      } catch {
        if (!controller.signal.aborted) setLive('Reconnecting…');
      }
      if (!controller.signal.aborted) {
        refresh();
        timer = setTimeout(() => void connect(), 4000);
      }
    }
    void connect();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [api, id, Boolean(group.data), refresh]);
  const messages = [
    ...new Map(
      (history.data?.pages.flatMap((page) => page.items) ?? []).map((m) => [m.id, m]),
    ).values(),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const newest = messages.at(-1)?.id;
  useEffect(() => {
    if (nearBottom.current) bottom.current?.scrollIntoView({ block: 'end' });
  }, [newest, pending.length, voice]);
  async function send(draft: Draft) {
    if (sending.current.has(draft.clientMessageId)) return;
    sending.current.add(draft.clientMessageId);
    setPending((old) => [
      ...old.filter((item) => item.draft.clientMessageId !== draft.clientMessageId),
      { draft, sending: true },
    ]);
    nearBottom.current = true;
    try {
      await api.send(id, draft);
      await history.refetch();
      setPending((old) =>
        old.filter((item) => item.draft.clientMessageId !== draft.clientMessageId),
      );
    } catch (error) {
      setPending((old) =>
        old.map((item) =>
          item.draft.clientMessageId === draft.clientMessageId
            ? {
                ...item,
                sending: false,
                error: error instanceof Error ? error.message : 'Send failed',
              }
            : item,
        ),
      );
    } finally {
      sending.current.delete(draft.clientMessageId);
    }
  }
  if (group.isPending) return <p role="status">Loading group…</p>;
  if (group.error || !group.data)
    return (
      <section className="kg-page">
        <p role="alert">{group.error?.message ?? 'Group unavailable'}</p>
        <Link to="/groups">Back to groups</Link>
      </section>
    );
  const denied =
    history.error &&
    'status' in history.error &&
    [401, 403, 404].includes(Number(history.error.status));
  const disabled = Boolean(group.data.disbandedAt || denied);
  return (
    <section className="chat-layout">
      <aside className="chat-sidebar">
        <Link to="/groups" className="kg-link">
          ← My groups
        </Link>
        <div className="chat-group-avatar">{group.data.name.slice(0, 2).toUpperCase()}</div>
        <h1>{group.data.name}</h1>
        <p>A little closer, wherever you are.</p>
        <nav aria-label="Group features">
          {[
            ['overview', 'Group details & invites', '✧'],
            ['calls', 'Voice & video calls', '↗'],
            ['expenses', 'Shared expenses', '◈'],
            ['events', 'Events', '◷'],
            ['photos', 'Photos', '▧'],
            ['members', 'Members', '♧'],
            ['location', 'Location', '⌖'],
          ].map(([path, label, icon]) => (
            <Link
              key={path}
              to={path === 'location' ? `/groups/${id}/location` : `/groups/${id}/${path}`}
            >
              <span>{icon}</span>
              {label}
              <span>›</span>
            </Link>
          ))}
        </nav>
        <div className="chat-side-note">
          Good conversations.
          <br />
          Great company.
        </div>
      </aside>
      <div className="chat-panel">
        <header className="chat-header">
          <div className="chat-mini-avatar">{group.data.name.slice(0, 1)}</div>
          <div>
            <h2>{group.data.name}</h2>
            <p>
              <span className="chat-live-dot" />
              {disabled ? 'Read-only group' : live}
            </p>
          </div>
          <Link to={`/groups/${id}/overview`} aria-label="Group details" className="chat-details">
            •••
          </Link>
        </header>
        <nav className="chat-mobile-features" aria-label="Quick group features">
          {['overview', 'calls', 'expenses', 'events', 'photos', 'members', 'location'].map(
            (path) => (
              <Link key={path} to={`/groups/${id}/${path}`}>
                {path === 'overview' ? 'Details' : path}
              </Link>
            ),
          )}
        </nav>
        <div
          className="chat-messages"
          ref={scroller}
          onScroll={() => {
            const el = scroller.current!;
            nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
          }}
        >
          {history.hasNextPage && (
            <button
              className="chat-older"
              disabled={history.isFetchingNextPage}
              onClick={() => {
                const el = scroller.current!,
                  height = el.scrollHeight;
                void history.fetchNextPage().then(() =>
                  requestAnimationFrame(() => {
                    el.scrollTop += el.scrollHeight - height;
                  }),
                );
              }}
            >
              Load earlier messages
            </button>
          )}
          {history.isPending && <p role="status">Loading messages…</p>}
          {history.error && (
            <div role="alert" className="chat-error">
              {history.error.message}
              <button onClick={refresh}>Try again</button>
            </div>
          )}
          {!history.isPending && !history.error && !messages.length && (
            <div className="chat-empty">
              <span>✦</span>
              <h3>Your group, your conversation</h3>
              <p>
                Say hello or share a voice note.
                <br />
                Only current group members can access this chat.
              </p>
            </div>
          )}
          {!denied &&
            messages.map((message, index) => (
              <div key={message.id}>
                {(!index ||
                  new Date(messages[index - 1].createdAt).toDateString() !==
                    new Date(message.createdAt).toDateString()) && (
                  <div className="chat-day">
                    {new Date(message.createdAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </div>
                )}
                <article
                  className={`chat-message ${message.senderId === user.id ? 'chat-own' : ''}`}
                >
                  <div className="chat-avatar" aria-hidden="true">
                    {message.senderName.slice(0, 1)}
                  </div>
                  <div>
                    <div className="chat-bubble">
                      <strong>{message.senderId === user.id ? 'You' : message.senderName}</strong>
                      {message.type === 'TEXT' ? (
                        <p>{message.text}</p>
                      ) : (
                        <VoicePlayer message={message} />
                      )}
                    </div>
                    <time dateTime={message.createdAt}>
                      {new Date(message.createdAt).toLocaleTimeString(undefined, {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  </div>
                </article>
              </div>
            ))}
          {!denied &&
            pending
              .filter(
                (item) =>
                  !messages.some(
                    (m) =>
                      m.senderId === user.id && m.clientMessageId === item.draft.clientMessageId,
                  ),
              )
              .map((item) => (
                <article className="chat-message chat-own" key={item.draft.clientMessageId}>
                  <div className="chat-bubble">
                    <strong>You</strong>
                    {item.draft.audio ? (
                      <LocalAudio blob={item.draft.audio} />
                    ) : (
                      <p>{item.draft.text}</p>
                    )}
                    <small role="status">{item.sending ? 'Sending…' : item.error}</small>
                    {!item.sending && (
                      <>
                        <button onClick={() => void send(item.draft)}>Retry send</button>
                        <button onClick={() => setPending((old) => old.filter((p) => p !== item))}>
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
          <div ref={bottom} />
        </div>
        {disabled ? (
          <p className="chat-readonly">
            {denied ? 'You no longer have access to this chat.' : 'This group is read-only.'}
          </p>
        ) : (
          <div className="chat-compose">
            {voice && (
              <div className="chat-preview">
                <span>Voice note preview</span>
                <LocalAudio blob={voice.audio} />
                <button onClick={() => setVoice(null)}>Discard</button>
                <button
                  className="chat-send"
                  onClick={() => {
                    void send({ clientMessageId: messageId(), ...voice });
                    setVoice(null);
                  }}
                >
                  Send voice note
                </button>
              </div>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!text.trim()) return;
                void send({ clientMessageId: messageId(), text: text.trim() });
                setText('');
              }}
            >
              <textarea
                aria-label="Message"
                placeholder={`Message ${group.data.name}…`}
                maxLength={4000}
                value={text}
                rows={1}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <button
                className="chat-send"
                type="submit"
                disabled={!text.trim()}
                aria-label="Send message"
              >
                ↑
              </button>
            </form>
            <VoiceRecorder
              disabled={Boolean(voice)}
              onReady={(audio, durationMs) => setVoice({ audio, durationMs })}
            />
          </div>
        )}
      </div>
    </section>
  );
}
