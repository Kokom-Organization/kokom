import { useCallback, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useGroupApi } from '../groups/context.tsx';
import { useChatApi, messageId, type Draft, type Message } from './api.tsx';
import { Icon, type IconName } from '../../ui/Icon.tsx';
import { VoicePlayer } from './ChatVoicePlayer.tsx';
import { SharedMessage } from './SharedMessage.tsx';
import { ChatAttachments } from './ChatAttachments.tsx';
import { VoiceRecorder } from './VoiceRecorder.tsx';
import { VoiceNotePlayer as LocalAudio } from './VoiceNotePlayer.tsx';
import { useWorkspace } from '../../workspace/context.tsx';
import { MessageReceipt } from './MessageReceipt.tsx';
import { useMessageReceipts } from './useMessageReceipts.ts';
import { EmojiPicker } from './EmojiPicker.tsx';
import { useStartCall } from '../calls/useStartCall.ts';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { Avatar } from '../../ui/Avatar.tsx';

import { ChatCallEntry, chatTimeline, useChatCalls } from '../calls/ChatCallEntry.tsx';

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
  const call = useStartCall(id);
  const groups = useGroupApi(),
    api = useChatApi(),
    user = groups.getCurrentUser();
  const client = useQueryClient();
  const { preferences, change } = useWorkspace();
  const draftKey = `kokom.draft.${user.id}.${id}`;
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [text, setText] = useState(() => {
      try {
        return sessionStorage.getItem(draftKey) ?? '';
      } catch {
        return '';
      }
    }),
    [voice, setVoice] = useState<{ audio: Blob; durationMs: number } | null>(null),
    [pending, setPending] = useState<Pending[]>([]);
  const bottom = useRef<HTMLDivElement>(null),
    scroller = useRef<HTMLDivElement>(null),
    nearBottom = useRef(true),
    sending = useRef(new Set<string>());
  useEffect(() => {
    try {
      if (text) sessionStorage.setItem(draftKey, text);
      else sessionStorage.removeItem(draftKey);
    } catch {
      /* Drafts remain available while the page is open. */
    }
  }, [text, draftKey]);
  const group = useQuery({ queryKey: ['group', id, user.id], queryFn: () => groups.getGroup(id) });
  const members = useQuery({
    queryKey: ['members', id, user.id],
    queryFn: () => groups.listMembers(id, undefined, 100),
    enabled: Boolean(group.data),
  });
  const calls = useChatCalls(id, Boolean(group.data));
  const history = useInfiniteQuery({
    refetchInterval: 3000,
    queryKey: ['chat', id, user.id],
    queryFn: ({ pageParam }) => api.list(id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(group.data),
  });
  const refresh = useCallback(() => {
    void history.refetch();
    void client.invalidateQueries({ queryKey: ['chat-previews', user.id] });
  }, [history.refetch, client, id, user.id]);
  useEffect(() => {
    if (!group.data) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function connect() {
      if (controller.signal.aborted) return;
      try {
        await api.watch(id, refresh, controller.signal);
      } catch {
        // Retry below while the conversation remains open.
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
  ]
    .filter(
      (message) => !preferences[id]?.deletedAt || message.createdAt > preferences[id].deletedAt!,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const newest = messages.at(-1)?.id;
  useMessageReceipts({
    roomId: id,
    userId: user.id,
    messages,
    onDelivered: (ids) => api.acknowledge(id, ids, 'delivered'),
    onRead: (ids) => api.acknowledge(id, ids, 'read'),
  });
  const newestAt = messages.at(-1)?.createdAt;
  useEffect(() => {
    if (newestAt && (!preferences[id]?.seenAt || newestAt > preferences[id].seenAt!)) {
      change(id, { seenAt: newestAt });
    }
  }, [id, newestAt, preferences, change]);
  const displayedMessages = search.trim()
    ? messages.filter((message) =>
        `${message.text ?? ''} ${message.senderName} ${message.shared?.title ?? ''}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
      )
    : messages;
  const visibleCalls = (calls.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (entry) =>
      (!preferences[id]?.deletedAt || entry.createdAt > preferences[id].deletedAt!) &&
      (!search.trim() ||
        `${entry.videoEnabled ? 'Video' : 'Audio'} call ${entry.participants.map((p) => p.name ?? '').join(' ')}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  );
  const timeline = chatTimeline(displayedMessages, visibleCalls);
  useEffect(() => {
    if (nearBottom.current) bottom.current?.scrollIntoView({ block: 'end' });
  }, [newest, timeline.at(-1)?.id, pending.length, voice]);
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
      void client.invalidateQueries({ queryKey: ['chat-previews', user.id] });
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
            <Avatar
              image={group.data.avatarUrl}
              name={group.data.name}
              className="chat-mini-avatar"
              decorative
            >
              {group.data.name.slice(0, 1).toUpperCase()}
            </Avatar>
            <div>
              <h2>{group.data.name}</h2>
              <p>
                {members.data
                  ? `${members.data.items.length}${members.data.nextCursor ? '+' : ''} members`
                  : 'Group details'}
                {disabled && ' · Read-only'}
              </p>
            </div>
          </Link>
          <button
            type="button"
            className="ws-icon-button ws-chat-search-button"
            aria-label="Search messages"
            aria-expanded={searchOpen}
            onClick={() => {
              setSearchOpen(!searchOpen);
              setSearch('');
            }}
          >
            <Icon name="search" size={20} />
          </button>
          <button
            type="button"
            aria-label="Call group"
            title={call.isPending ? 'Starting call…' : 'Call group'}
            className="chat-header-action"
            disabled={disabled || call.isPending}
            onClick={call.start}
          >
            <Icon name="call" size={22} />
          </button>
          <Link to={`/groups/${id}/members`} aria-label="Group details" className="chat-details">
            <Icon name="more" size={22} />
          </Link>
        </header>
        <ErrorBanner error={call.error} onDismiss={call.reset} />
        {searchOpen && (
          <div className="ws-message-search">
            <Icon name="search" size={18} />
            <input
              autoFocus
              type="search"
              aria-label="Search messages in this chat"
              placeholder="Search messages, people, and shared items"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchOpen(false);
                  setSearch('');
                }
              }}
            />
            <span role="status">
              {search.trim()
                ? `${displayedMessages.length} found in loaded messages`
                : 'Search this conversation'}
            </span>
            <button
              className="ws-icon-button"
              aria-label="Close message search"
              onClick={() => {
                setSearchOpen(false);
                setSearch('');
              }}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        )}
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
          {calls.hasNextPage && (
            <button
              className="chat-older"
              disabled={calls.isFetchingNextPage}
              onClick={() => void calls.fetchNextPage()}
            >
              Load earlier calls
            </button>
          )}
          {calls.isError && (
            <div className="chat-error">
              Call history could not load.{' '}
              <button onClick={() => void calls.refetch()}>Retry call history</button>
            </div>
          )}
          {history.isPending && <p role="status">Loading messages…</p>}
          {history.error && (
            <div role="alert" className="chat-error">
              {history.error.message}
              <button onClick={refresh}>Try again</button>
            </div>
          )}
          {!history.isPending && !history.error && !messages.length && !visibleCalls.length && (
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
            timeline.map((entry, index) => {
              const previous = timeline[index - 1];
              const previousMessage = previous?.kind === 'message' ? previous.value : undefined;
              if (entry.kind === 'call')
                return (
                  <div key={entry.id}>
                    {(!previous ||
                      new Date(previous.createdAt).toDateString() !==
                        new Date(entry.createdAt).toDateString()) && (
                      <div className="chat-day">{dayLabel(entry.createdAt)}</div>
                    )}
                    <ChatCallEntry call={entry.value} />
                  </div>
                );
              const message = entry.value;
              return (
                <div key={entry.id}>
                  {(!index ||
                    new Date(previous.createdAt).toDateString() !==
                      new Date(message.createdAt).toDateString()) && (
                    <div className="chat-day">{dayLabel(message.createdAt)}</div>
                  )}
                  <article
                    data-message-id={message.id}
                    className={`chat-message ${message.senderId === user.id ? 'chat-own' : ''} ${previousMessage && previousMessage.senderId === message.senderId && new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < 300000 && new Date(previous.createdAt).toDateString() === new Date(message.createdAt).toDateString() ? 'chat-grouped' : ''}`}
                  >
                    <Avatar
                      image={
                        members.data?.items.find((member) => member.userId === message.senderId)
                          ?.avatarUrl
                      }
                      name={message.senderName}
                      className="chat-avatar"
                      decorative
                    >
                      {message.senderName.slice(0, 1)}
                    </Avatar>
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
                        <div className="chat-message-meta">
                          <time dateTime={message.createdAt}>
                            {new Date(message.createdAt).toLocaleTimeString(undefined, {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </time>
                          {message.senderId === user.id && <MessageReceipt counts={message} />}
                        </div>
                      </div>
                    </div>
                  </article>
                </div>
              );
            })}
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
            {emojiOpen && (
              <EmojiPicker
                onClose={() => setEmojiOpen(false)}
                onSelect={(emoji) => {
                  setText((old) => old + emoji);
                  setEmojiOpen(false);
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')
                      ?.focus(),
                  );
                }}
              />
            )}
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
              <button
                type="button"
                className="ws-icon-button"
                aria-label="Choose emoji"
                aria-expanded={emojiOpen}
                onClick={() => setEmojiOpen(!emojiOpen)}
              >
                <Icon name="smile" size={23} />
              </button>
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
                <VoiceRecorder
                  disabled={Boolean(voice)}
                  onReady={(audio, durationMs) => setVoice({ audio, durationMs })}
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
          </div>
        )}
      </div>
    </section>
  );
}
