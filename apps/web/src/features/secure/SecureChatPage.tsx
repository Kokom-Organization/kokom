import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useGroupApi } from '../groups/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { VoiceRecorder } from '../chat/VoiceRecorder.tsx';
import { MessageReceipt } from '../chat/MessageReceipt.tsx';
import { useMessageReceipts } from '../chat/useMessageReceipts.ts';
import { messageId } from '../chat/api.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { useSecureApi } from './api.tsx';
import {
  generateIdentity,
  reveal,
  seal,
  unlockIdentity,
  validatedKeys,
  type PrivateKey,
} from './crypto.ts';
import { protect, read, remove, unprotect, write } from './vault.ts';
import { enableBackground, flush, pending, queue, retryQueued, type Queued } from './outbox.ts';
import type { Audience, PlainMessage, SecureMessage } from './types.ts';
import { registerPasskey, restorePasskey } from './passkeys.ts';
import { useWorkspace } from '../../workspace/context.tsx';
import { SecureAttachment } from './SecureAttachment.tsx';
import { Filters } from '../../workspace/components.tsx';
import { EmojiPicker } from '../chat/EmojiPicker.tsx';
import { Avatar } from '../../ui/Avatar.tsx';

import { ChatCallEntry, chatTimeline, useChatCalls } from '../calls/ChatCallEntry.tsx';

export function SecureChatPage() {
  const { id, room } = useParams();
  return <SecureChat key={room ?? id} roomId={room ?? id ?? ''} group={!room} />;
}
function SecureChat({ roomId, group }: { roomId: string; group: boolean }) {
  const [params, setParams] = useSearchParams();
  const fileKind = params.get('files') ?? 'all';
  const api = useSecureApi();
  const groups = useGroupApi();
  const uid = groups.getCurrentUser().id;
  const { preferences, change } = useWorkspace();
  const [key, setKey] = useState<PrivateKey>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [recovery, setRecovery] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [locked, setLocked] = useState(false);
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [file, setFile] = useState<File>();
  const [queued, setQueued] = useState<Array<{ key: string; value: Queued }>>([]);
  const [opened, setOpened] = useState<Record<string, PlainMessage | string>>({});
  const [historicalKeys, setHistoricalKeys] = useState<Audience[]>([]);
  const [notice, setNotice] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const groupQuery = useQuery({
    queryKey: ['group', roomId, uid],
    queryFn: () => groups.getGroup(roomId),
    enabled: group,
  });
  const audience = useQuery({
    queryKey: ['secure-audience', roomId, uid],
    queryFn: () => api.audience(roomId),
    refetchInterval: 15000,
  });
  const calls = useChatCalls(roomId, Boolean(key) && Boolean(audience.data));
  const history = useInfiniteQuery({
    queryKey: ['secure-messages', roomId, uid],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.history(roomId, pageParam),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    refetchInterval: 5000,
    enabled: Boolean(key),
  });
  const messages = (history.data?.pages.flatMap((p) => p.items) ?? [])
    .filter(
      (message) =>
        !preferences[roomId]?.deletedAt || message.createdAt > preferences[roomId].deletedAt!,
    )
    .slice()
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));
  useEffect(() => {
    const mark = () => {
      const latest = messages.at(-1);
      if (
        document.visibilityState !== 'visible' ||
        !latest ||
        typeof opened[latest.id] !== 'object'
      )
        return;
      const seenAt = new Date(latest.createdAt).toISOString();
      if (!preferences[roomId]?.seenAt || seenAt > preferences[roomId].seenAt!)
        change(roomId, { seenAt });
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [messages.at(-1)?.id, opened, preferences, roomId, change]);
  const name =
    groupQuery.data?.name ??
    audience.data
      ?.filter((p) => p.userId !== uid)
      .map((p) => p.name)
      .join(', ') ??
    'Encrypted conversation';

  async function prepare(secret?: string) {
    if (!window.isSecureContext || !crypto.subtle || !navigator.locks) {
      setError(new Error('Encrypted chat needs HTTPS or localhost. Use your secure app address.'));
      return;
    }
    setWorking(true);
    setError(null);
    try {
      await navigator.locks.request(`kokom-identity:${uid}`, async () => {
        let identity = await api.identity();
        if (!identity.publicKey || !identity.protectedKey) {
          if (secret || (await read(`own-fingerprint:${uid}`)))
            throw new Error(
              'Your original chat identity is missing on the server. Do not overwrite it; restore the M2 database backup.',
            );
          const generated = await generateIdentity(uid);
          await protect(uid, 'recovery', generated.passphrase);
          await api.enroll({
            publicKey: generated.publicKey,
            protectedKey: generated.protectedKey,
          });
          identity = {
            publicKey: generated.publicKey,
            protectedKey: generated.protectedKey,
            fingerprint: generated.key.getFingerprint(),
          };
          setRecovery(generated.passphrase);
        }
        const local = secret || (await unprotect(uid, 'recovery'));
        if (!local) {
          setLocked(true);
          return;
        }
        const openedKey = await unlockIdentity(
          uid,
          identity.protectedKey!,
          identity.publicKey!,
          local.trim(),
        );
        const pin = await read<string>(`own-fingerprint:${uid}`);
        if (pin && pin !== openedKey.getFingerprint())
          throw new Error('Your account fingerprint changed. Restore the original chat keys.');
        await protect(uid, 'recovery', local.trim());
        await write(`own-fingerprint:${uid}`, openedKey.getFingerprint());
        setKey(openedKey);
        setLocked(false);
        setRecoveryInput('');
      });
    } catch (e) {
      setError(e);
    } finally {
      setWorking(false);
    }
  }
  useEffect(() => {
    void prepare();
  }, [uid, api]);
  useEffect(() => {
    const register = (event: Event) => {
      const token = (event as CustomEvent).detail?.token;
      if (typeof token === 'string')
        void api
          .nativePush(token)
          .then(() => setNotice('Android background notifications enabled.'))
          .catch(setError);
    };
    window.addEventListener('kokom-native-push', register);
    return () => window.removeEventListener('kokom-native-push', register);
  }, [api]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const items = await pending(uid);
      if (active) setQueued(items.filter((i) => i.value.roomId === roomId));
    };
    const send = () => {
      if (navigator.onLine)
        void flush(uid, api)
          .then(refresh)
          .then(() => history.refetch())
          .catch(() => {});
    };
    void refresh();
    send();
    window.addEventListener('kokom-outbox', refresh);
    window.addEventListener('online', send);
    const timer = setInterval(send, 10000);
    return () => {
      active = false;
      window.removeEventListener('kokom-outbox', refresh);
      window.removeEventListener('online', send);
      clearInterval(timer);
    };
  }, [uid, api, roomId]);
  useEffect(() => {
    if (!key || !audience.data) return;
    let cancelled = false;
    void (async () => {
      const next: Record<string, PlainMessage | string> = {};
      const missing = [...new Set(messages.map((m) => m.senderId))].filter(
        (id) => !audience.data!.some((p) => p.userId === id),
      );
      const historical = missing.length
        ? await api.historicalKeys(roomId, missing.slice(0, 100)).catch(() => [])
        : [];
      for (const message of messages) {
        if (message.deletedAt) continue;
        try {
          const sender =
            audience.data!.find((p) => p.userId === message.senderId) ??
            historical
              .map((p) => ({ ...p, name: message.senderName }))
              .find((p) => p.userId === message.senderId);
          if (!sender) throw new Error('The sender’s identity is unavailable.');
          const pinKey = `pin:${uid}:${sender.userId}`;
          const pin = await read<string>(pinKey);
          if (pin && pin !== sender.fingerprint)
            throw new Error(
              'The sender’s key changed. Verify their fingerprint before opening this message.',
            );
          next[message.id] = await reveal(message, key, sender);
          if (sender.fingerprint) await write(pinKey, sender.fingerprint);
        } catch (e) {
          next[message.id] = e instanceof Error ? e.message : 'Unable to decrypt message';
        }
      }
      if (!cancelled) {
        setOpened(next);
        setHistoricalKeys(
          historical.map((p) => ({
            ...p,
            name: messages.find((m) => m.senderId === p.userId)?.senderName ?? 'Member',
          })),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, audience.data, history.data]);
  useMessageReceipts({
    roomId,
    userId: uid,
    messages: messages.map((m) => ({
      ...m,
      ready: Boolean(key) && typeof opened[m.id] === 'object',
    })),
    onRead: (ids) => api.read(roomId, ids),
  });
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.at(-1)?.id, calls.data?.pages[0]?.items[0]?.id]);
  async function send() {
    if (!key || (!text.trim() && !file) || working) return;
    setWorking(true);
    setError(null);
    try {
      const people = navigator.onLine
        ? await audience.refetch()
        : { data: audience.data, error: undefined };
      if (!people.data)
        throw people.error ?? new Error('Could not verify the conversation members.');
      await validatedKeys(people.data);
      for (const person of people.data) {
        const pinned = await read<string>(`pin:${uid}:${person.userId}`);
        if (pinned && pinned !== person.fingerprint)
          throw new Error(
            `The chat key for ${person.name} changed. Verify their fingerprint before sending.`,
          );
        if (person.fingerprint) await write(`pin:${uid}:${person.userId}`, person.fingerprint);
      }
      const draft = await seal(roomId, uid, messageId(), text.trim(), people.data, key, file);
      await queue(uid, roomId, draft);
      setText('');
      setFile(undefined);
      await enableBackground(uid, api).catch(() =>
        setNotice(
          'Queued safely. Keep Kokom open to send; background delivery is unavailable on this device.',
        ),
      );
      await flush(uid, api);
      if (navigator.onLine) await history.refetch();
    } catch (e) {
      setError(e);
    } finally {
      setWorking(false);
    }
  }
  async function notifications() {
    try {
      const native = (window as Window & { KokomAndroid?: { requestPushToken(): void } })
        .KokomAndroid;
      if (native) {
        native.requestPushToken();
        return;
      }
      if (!('serviceWorker' in navigator) || !('PushManager' in window))
        throw new Error('Use an installed browser app for background notifications.');
      if ((await Notification.requestPermission()) !== 'granted')
        throw new Error('Allow notifications in your browser settings to enable alerts.');
      const { publicKey } = await api.pushKey();
      const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
        c.charCodeAt(0),
      );
      const reg = await navigator.serviceWorker.register('/kokom-worker.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }));
      await api.subscribe(sub.toJSON());
      setNotice('Background notifications enabled for this device.');
    } catch (e) {
      setError(e);
    }
  }
  const visible = messages.filter((m) => {
    const plain = opened[m.id];
    if (fileKind !== 'all') {
      if (typeof plain !== 'object' || !plain.file) return false;
      const type = plain.file.type;
      if (fileKind === 'photos' && !type.startsWith('image/')) return false;
      if (fileKind === 'videos' && !type.startsWith('video/')) return false;
      if (fileKind === 'audio' && !type.startsWith('audio/')) return false;
      if (fileKind === 'documents' && /^(image|video|audio)\//.test(type)) return false;
    }
    return (
      !search.trim() ||
      (typeof plain === 'object' &&
        `${plain.text} ${m.senderName} ${plain.file?.name ?? ''}`
          .toLowerCase()
          .includes(search.toLowerCase()))
    );
  });
  const visibleCalls = (calls.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (entry) =>
      fileKind === 'all' &&
      (!preferences[roomId]?.deletedAt || entry.createdAt > preferences[roomId].deletedAt!) &&
      (!search.trim() ||
        `${entry.videoEnabled ? 'Video' : 'Audio'} call ${entry.participants.map((p) => p.name ?? '').join(' ')}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())),
  );
  const timeline = chatTimeline(visible, visibleCalls);
  return (
    <section className="chat-layout secure-layout">
      <div className="chat-panel">
        <header className="chat-header">
          <Link to="/groups" className="ws-icon-button" aria-label="Back to chats">
            <Icon name="back" />
          </Link>
          <Avatar
            image={
              group
                ? groupQuery.data?.avatarUrl
                : audience.data?.find((person) => person.userId !== uid)?.avatarUrl
            }
            name={name}
            className="chat-mini-avatar"
          />
          <div className="secure-heading">
            <h2>{name}</h2>
            <p>End-to-end encrypted · {audience.data?.length ?? '…'} participants</p>
          </div>
          <button
            className="ws-icon-button"
            title="Enable notifications"
            aria-label="Enable background notifications"
            onClick={() => void notifications()}
          >
            <Icon name="bell" />
          </button>
          <button
            className="ws-icon-button"
            title="Chat backup and keys"
            aria-label="Show recovery secret"
            onClick={() => void unprotect(uid, 'recovery').then((s) => setRecovery(s ?? ''))}
          >
            <Icon name="settings" />
          </button>
        </header>
        {!group && (
          <nav className="ws-chat-tools">
            <Link to={`/private/${roomId}/calls`}>
              <Icon name="call" size={15} />
              Audio & video calls
            </Link>
            <Link to="/private">Your private conversations</Link>
          </nav>
        )}
        <ErrorBanner
          error={error ?? audience.error ?? history.error}
          onDismiss={() => setError(null)}
        />
        {notice && (
          <p className="secure-notice" role="status">
            {notice}
            <button onClick={() => setNotice('')}>Dismiss</button>
          </p>
        )}
        {recovery && (
          <div className="secure-recovery">
            <h3>Keep your chat recovery secret</h3>
            <p>
              Use this secret to link Android or another browser. Anyone with it and access to your
              account can restore your chat keys. Store it privately.
            </p>
            <code>{recovery}</code>
            <p className="kg-muted">Fingerprint: {key?.getFingerprint()}</p>
            <button
              className="kg-btn kg-btn-secondary"
              onClick={() =>
                void navigator.clipboard
                  .writeText(recovery)
                  .then(() => setNotice('Recovery secret copied. Keep it somewhere private.'))
                  .catch(() => setError(new Error('Select and copy the recovery secret manually.')))
              }
            >
              Copy secret
            </button>
            <button
              className="kg-btn kg-btn-secondary"
              onClick={() =>
                void registerPasskey(uid, recovery, api)
                  .then(() =>
                    setNotice('Restore passkey saved. Keep your recovery secret as a backup.'),
                  )
                  .catch(setError)
              }
            >
              Create restore passkey
            </button>
            <button className="kg-btn kg-btn-primary" onClick={() => setRecovery('')}>
              I’ve saved it
            </button>
          </div>
        )}
        {!key ? (
          <div className="secure-unlock">
            <Icon name="check" size={40} />
            <h2>
              {working
                ? 'Preparing your encrypted space…'
                : locked
                  ? 'Link this device'
                  : 'Encrypted conversations'}
            </h2>
            <p>
              {locked
                ? 'Enter the recovery secret from your original device’s chat settings. Your chat keys will be stored in this device’s protected vault.'
                : 'Your messages and files are encrypted on your device before they reach the server.'}
            </p>
            {locked && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void prepare(recoveryInput);
                }}
              >
                <input
                  aria-label="Chat recovery secret"
                  type="password"
                  autoComplete="off"
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value)}
                  required
                />
                <button className="kg-btn kg-btn-primary" disabled={working}>
                  Link device
                </button>
                <button
                  type="button"
                  className="kg-btn kg-btn-secondary"
                  disabled={working}
                  onClick={() =>
                    void restorePasskey(uid, api)
                      .then((secret) => prepare(secret))
                      .catch(setError)
                  }
                >
                  Restore with passkey
                </button>
              </form>
            )}
            {!working && !locked && (
              <button className="kg-btn kg-btn-primary" onClick={() => void prepare()}>
                Set up encrypted chat
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="ws-message-search">
              <Icon name="search" size={17} />
              <input
                type="search"
                aria-label="Search encrypted messages"
                placeholder="Search decrypted messages on this device"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <span>{search ? `${visible.length} found` : ''}</span>
            </div>
            <Filters
              label="Encrypted media filters"
              value={fileKind}
              options={[
                ['all', 'Messages'],
                ['photos', 'Photos'],
                ['videos', 'Videos'],
                ['documents', 'Documents'],
                ['audio', 'Audio'],
              ]}
              onChange={(value) => setParams(value === 'all' ? {} : { files: value })}
            />
            <div className="chat-messages">
              {history.hasNextPage && (
                <button
                  className="chat-older"
                  disabled={history.isFetchingNextPage}
                  onClick={() => void history.fetchNextPage()}
                >
                  Load earlier messages
                </button>
              )}
              {calls.hasNextPage && fileKind === 'all' && (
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
              {history.isPending && <p role="status">Opening your messages…</p>}
              {!history.isPending && !messages.length && !visibleCalls.length && (
                <div className="chat-empty">
                  <span>
                    <Icon name="check" size={32} />
                  </span>
                  <h3>Just between your people.</h3>
                  <p>
                    Messages and attachments are encrypted before upload.
                    <br />
                    Start with a hello.
                  </p>
                </div>
              )}
              {timeline.map((entry) => {
                if (entry.kind === 'call')
                  return <ChatCallEntry key={entry.id} call={entry.value} direct={!group} />;
                const message = entry.value;
                const plain = opened[message.id];
                return (
                  <article
                    data-message-id={message.id}
                    className={`chat-message${message.senderId === uid ? ' chat-own' : ''}`}
                    key={message.id}
                  >
                    <div>
                      <div className="chat-bubble">
                        <strong>{message.senderName}</strong>
                        {message.deletedAt ? (
                          <p className="secure-deleted">This message was deleted.</p>
                        ) : typeof plain === 'string' ? (
                          <p role="status">{plain}</p>
                        ) : plain ? (
                          <>
                            <p>{plain.text}</p>
                            {plain.file && (
                              <SecureAttachment
                                message={message}
                                manifest={plain.file}
                                own={key}
                                sender={
                                  audience.data?.find((p) => p.userId === message.senderId) ??
                                  historicalKeys.find((p) => p.userId === message.senderId)
                                }
                              />
                            )}
                          </>
                        ) : (
                          <p>Decrypting…</p>
                        )}
                        <div className="secure-message-meta">
                          <time dateTime={message.createdAt}>
                            {new Date(message.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </time>
                          {message.senderId === uid && <MessageReceipt counts={message} />}
                          <details>
                            <summary aria-label="Message options">
                              <Icon name="more" size={14} />
                            </summary>
                            <div>
                              {typeof plain === 'object' && (
                                <button
                                  onClick={() =>
                                    setText(
                                      `> ${message.senderName}: ${plain.text.slice(0, 300)}\n\n`,
                                    )
                                  }
                                >
                                  Reply
                                </button>
                              )}
                              <button
                                onClick={() =>
                                  void api
                                    .remove(roomId, message.id, 'me')
                                    .then(() => history.refetch())
                                    .catch(setError)
                                }
                              >
                                Delete for me
                              </button>
                              {message.senderId === uid && !message.deletedAt && (
                                <button
                                  onClick={() => {
                                    if (
                                      confirm(
                                        'Delete this message for everyone? This cannot be undone.',
                                      )
                                    )
                                      void api
                                        .remove(roomId, message.id, 'everyone')
                                        .then(() => history.refetch())
                                        .catch(setError);
                                  }}
                                >
                                  Delete for everyone
                                </button>
                              )}
                            </div>
                          </details>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
              {queued.map((item) => (
                <div className="secure-queued" key={item.key}>
                  <Icon name="chat" size={17} />
                  <span>
                    {item.value.error ??
                      'Encrypted message queued. Waiting for server confirmation.'}
                  </span>
                  {item.value.error && (
                    <button onClick={() => void retryQueued(item.key).then(() => flush(uid, api))}>
                      Retry
                    </button>
                  )}
                  <button
                    onClick={() =>
                      void remove(item.key)
                        .then(() => pending(uid))
                        .then((items) => setQueued(items.filter((i) => i.value.roomId === roomId)))
                    }
                  >
                    Cancel
                  </button>
                </div>
              ))}
              <div ref={bottom} />
            </div>
            <div className="chat-compose">
              {emojiOpen && (
                <EmojiPicker
                  onClose={() => setEmojiOpen(false)}
                  onSelect={(emoji) => {
                    setText((old) => old + emoji);
                    setEmojiOpen(false);
                    requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLTextAreaElement>(
                          'textarea[aria-label="Encrypted message"]',
                        )
                        ?.focus(),
                    );
                  }}
                />
              )}
              {file && (
                <div className="secure-file-preview">
                  <Icon name="attach" size={17} />
                  {file.name}
                  <button onClick={() => setFile(undefined)}>Remove</button>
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
                <label className="ws-icon-button" title="Attach an encrypted file">
                  <Icon name="attach" size={22} />
                  <input
                    className="secure-file-input"
                    type="file"
                    aria-label="Attach encrypted file"
                    accept="image/png,image/jpeg,image/webp,image/gif,audio/*,video/mp4,video/webm,application/pdf"
                    onChange={(e) => {
                      setFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send();
                  }}
                >
                  <textarea
                    aria-label="Encrypted message"
                    placeholder="Write an encrypted message…"
                    maxLength={4000}
                    rows={1}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                  />
                  <VoiceRecorder
                    disabled={working}
                    onReady={(audio) =>
                      setFile(
                        new File(
                          [audio],
                          `voice-${Date.now()}.${audio.type.includes('ogg') ? 'ogg' : audio.type.includes('mp4') ? 'm4a' : 'webm'}`,
                          { type: audio.type.split(';')[0] },
                        ),
                      )
                    }
                  />
                  <button
                    type="submit"
                    className="chat-send"
                    aria-label="Send encrypted message"
                    disabled={working || (!text.trim() && !file)}
                  >
                    ↑
                  </button>
                </form>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
