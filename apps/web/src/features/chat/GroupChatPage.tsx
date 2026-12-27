import { useCallback, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../groups/context.tsx';
import { useChatApi, messageId, type Draft, type Message } from './api.tsx';
import { Icon, type IconName } from '../../ui/Icon.tsx';
import { VoicePlayer } from './ChatVoicePlayer.tsx';
import { SharedMessage } from './SharedMessage.tsx';
import { ChatAttachments } from './ChatAttachments.tsx';
import { VoiceRecorder } from './VoiceRecorder.tsx';
import { VoiceNotePlayer as LocalAudio } from './VoiceNotePlayer.tsx';

type Pending = { draft: Draft; error?: string; sending: boolean };
function dayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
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
  const members = useQuery({
    queryKey: ['members', id, user.id],
    queryFn: () => groups.listMembers(id, undefined, 100),
    enabled: Boolean(group.data),
  });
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
          {(
            [
              ['members', 'Group details', 'groups'],
              ['calls', 'Calls', 'call'],
              ['expenses', 'Expenses', 'wallet'],
              ['events', 'Events', 'calendar'],
              ['photos', 'Photos', 'photo'],
              ['location', 'Location', 'map'],
            ] as Array<[string, string, IconName]>
          ).map(([path, label, icon]) => (
            <Link
              key={path}
              to={path === 'location' ? `/groups/${id}/location` : `/groups/${id}/${path}`}
            >
              <span>
                <Icon name={icon} size={19} />
              </span>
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
          <Link to="/groups" className="chat-back" aria-label="Back to my groups">
            ←
          </Link>
          <Link
            to={`/groups/${id}/members`}
            className="chat-group-link"
            aria-label="Open group details"
          >
            <div className="chat-mini-avatar" aria-hidden="true">
              {group.data.name.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <h2>{group.data.name}</h2>
              <p>
                {members.data
                  ? `${members.data.items.length}${members.data.nextCursor ? '+' : ''} members`
                  : 'Group details'}
                <span aria-hidden="true"> · </span>
                <span className="chat-live-dot" />
                {disabled ? 'Read-only' : live}
              </p>
            </div>
          </Link>
          <Link to={`/groups/${id}/calls`} aria-label="Group calls" className="chat-header-action">
            <Icon name="call" size={22} />
          </Link>
          <Link to={`/groups/${id}/members`} aria-label="Group details" className="chat-details">
            <Icon name="more" size={22} />
          </Link>
        </header>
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
                  <div className="chat-day">{dayLabel(message.createdAt)}</div>
                )}
                <article
                  className={`chat-message ${message.senderId === user.id ? 'chat-own' : ''} ${index > 0 && messages[index - 1].senderId === message.senderId && new Date(message.createdAt).getTime() - new Date(messages[index - 1].createdAt).getTime() < 300000 && new Date(messages[index - 1].createdAt).toDateString() === new Date(message.createdAt).toDateString() ? 'chat-grouped' : ''}`}
                >
                  <div className="chat-avatar" aria-hidden="true">
                    {message.senderName.slice(0, 1)}
                  </div>
                  <div>
                    <div className="chat-bubble">
                      <strong>{message.senderId === user.id ? 'You' : message.senderName}</strong>
                      {message.type === 'TEXT' ? (
                        <p>{message.text}</p>
                      ) : message.type === 'VOICE' ? (
                        <VoicePlayer message={message} />
                      ) : (
                        <SharedMessage message={message} />
                      )}
                      <time dateTime={message.createdAt}>
                        {new Date(message.createdAt).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                    </div>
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
            <div className="chat-input-row">
              <ChatAttachments
                groupId={id}
                onShared={refresh}
                onRecord={() => {
                  document
                    .querySelector<HTMLButtonElement>('button[aria-label="Record voice message"]')
                    ?.click();
                }}
              />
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
                    if (
                      event.key === 'Enter' &&
                      !event.shiftKey &&
                      !event.nativeEvent.isComposing
                    ) {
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
            </div>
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
