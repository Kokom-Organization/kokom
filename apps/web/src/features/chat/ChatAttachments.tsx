import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { Icon, type IconName } from '../../ui/Icon.tsx';
import { useGroupApi } from '../groups/context.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { uploadPhoto } from '../groups/photo-upload.ts';
import type { Photo } from '../groups/types.ts';
import { ExpenseForm } from '../expenses/ExpenseForm.tsx';
import { useExpenseApi } from '../expenses/context.tsx';
import type { Expense } from '../expenses/types.ts';
import { money } from '../expenses/money.ts';
import { CreateEventPage } from '../events/pages/CreateEventPage.tsx';
import { LocationMapPage } from '../location/pages/LocationMapPage.tsx';
import { messageId, useChatApi, type SharedKind } from './api.tsx';

type Attachment = 'photos' | 'camera' | 'expense' | 'event' | 'location';
const choices: Array<{ key: Attachment | 'voice'; label: string; icon: IconName }> = [
  { key: 'photos', label: 'Photos', icon: 'photo' },
  { key: 'camera', label: 'Camera', icon: 'camera' },
  { key: 'voice', label: 'Voice note', icon: 'mic' },
  { key: 'expense', label: 'Shared expense', icon: 'wallet' },
  { key: 'event', label: 'Event', icon: 'calendar' },
  { key: 'location', label: 'Location', icon: 'map' },
];

export function ChatAttachments({
  groupId,
  onShared,
  onRecord,
}: {
  groupId: string;
  onShared: () => void;
  onRecord: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [kind, setKind] = useState<Attachment | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const menuId = useId();
  const [params, setParams] = useSearchParams();
  const requested = params.get('attach');
  const groups = useGroupApi();
  const chat = useChatApi();
  const client = useQueryClient();
  const shareKeys = useRef(new Map<string, string>());
  useEffect(() => {
    if (requested && ['photos', 'expense', 'event', 'location'].includes(requested)) {
      setKind(requested as Attachment);
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.delete('attach');
          return next;
        },
        { replace: true },
      );
    }
  }, [requested, setParams]);
  useEffect(() => {
    if (kind) {
      shareKeys.current.clear();
      dialog.current?.showModal();
    } else {
      setBusy(false);
      trigger.current?.focus({ preventScroll: true });
    }
  }, [kind]);
  useEffect(() => {
    if (!menu) return;
    box.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const close = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setMenu(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menu]);
  async function shared(kind: SharedKind, id: string, key?: string) {
    const scope = `${kind}:${id}`;
    const stableKey = key ?? shareKeys.current.get(scope) ?? messageId();
    shareKeys.current.set(scope, stableKey);
    await chat.send(groupId, { clientMessageId: stableKey, shared: { kind, id } });
    onShared();
    void client.invalidateQueries({ queryKey: ['shared-history', groupId] });
    void client.invalidateQueries({ queryKey: ['photos', groupId] });
    void client.invalidateQueries({ queryKey: ['expenses', groupId] });
    void client.invalidateQueries({ queryKey: ['events', groupId] });
  }
  const close = () => {
    if (!busy) setKind(null);
  };
  return (
    <div className="chat-attach" ref={box}>
      <button
        ref={trigger}
        type="button"
        className="chat-attach-trigger"
        aria-label="Attach to chat"
        aria-haspopup="menu"
        aria-expanded={menu}
        aria-controls={menuId}
        onClick={() => setMenu(!menu)}
      >
        <Icon name="attach" size={23} />
      </button>
      {menu && (
        <div
          role="menu"
          aria-label="Chat attachments"
          id={menuId}
          className="chat-attach-menu"
          onKeyDown={(event) => {
            const buttons = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
            ];
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === 'Escape') {
              event.preventDefault();
              setMenu(false);
              trigger.current?.focus();
            }
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? buttons.length - 1
                    : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) %
                      buttons.length;
              buttons[next]?.focus();
            }
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) setMenu(false);
          }}
        >
          {choices.map((choice) => (
            <button
              role="menuitem"
              type="button"
              key={choice.key}
              onClick={() => {
                setMenu(false);
                if (choice.key === 'voice') onRecord();
                else setKind(choice.key);
              }}
            >
              <span className={`chat-attach-icon is-${choice.key}`}>
                <Icon name={choice.icon} size={21} />
              </span>
              {choice.label}
            </button>
          ))}
        </div>
      )}
      {kind &&
        createPortal(
          <dialog
            ref={dialog}
            className="kg-modal chat-attachment-dialog"
            aria-label={
              kind === 'expense'
                ? 'Share expense'
                : kind === 'event'
                  ? 'Share event'
                  : kind === 'location'
                    ? 'Share location'
                    : 'Share photos'
            }
            onCancel={(event) => {
              event.preventDefault();
              close();
            }}
          >
            <header>
              <h2>
                {kind === 'expense'
                  ? 'Shared expense'
                  : kind === 'event'
                    ? 'Plan an event'
                    : kind === 'location'
                      ? 'Share location'
                      : kind === 'camera'
                        ? 'Take a photo'
                        : 'Share photos'}
              </h2>
              <button
                autoFocus
                type="button"
                className="kg-btn kg-btn-ghost"
                disabled={busy}
                onClick={close}
              >
                Close
              </button>
            </header>
            {(kind === 'photos' || kind === 'camera') && (
              <PhotoShare
                groupId={groupId}
                camera={kind === 'camera'}
                share={shared}
                onBusy={setBusy}
                onDone={() => setKind(null)}
              />
            )}
            {kind === 'expense' && (
              <ExpenseShare
                groupId={groupId}
                share={shared}
                onBusy={setBusy}
                onDone={() => setKind(null)}
              />
            )}
            {kind === 'event' && (
              <CreateEventPage
                embedded
                onCancel={close}
                onBusy={setBusy}
                onCreated={async (event) => {
                  await shared('EVENT', event.id);
                  setKind(null);
                }}
              />
            )}
            {kind === 'location' && (
              <>
                <LocationMapPage currentUserId={groups.getCurrentUser().id} embedded />
                <ShareMap
                  groupId={groupId}
                  share={shared}
                  onBusy={setBusy}
                  onDone={() => setKind(null)}
                />
              </>
            )}
          </dialog>,
          document.body,
        )}
    </div>
  );
}

function PhotoDraft({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const value = URL.createObjectURL(file);
    setUrl(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  return <img src={url} alt={file.name} />;
}

function PhotoShare({
  groupId,
  camera,
  share,
  onBusy,
  onDone,
}: {
  groupId: string;
  camera: boolean;
  share: (kind: SharedKind, id: string, key?: string) => Promise<void>;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const api = useGroupApi();
  const [files, setFiles] = useState<
    Array<{ id: string; file: File; sent?: boolean; error?: string }>
  >([]);
  const uploaded = useRef(new Map<string, Photo>());
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    onBusy(true);
    let failed = false;
    try {
      for (const item of files.filter((file) => !file.sent)) {
        try {
          const photo =
            uploaded.current.get(item.id) ?? (await uploadPhoto(api, groupId, item.file));
          uploaded.current.set(item.id, photo);
          await share('PHOTO', photo.id, item.id);
          setFiles((current) =>
            current.map((file) =>
              file.id === item.id ? { ...file, sent: true, error: undefined } : file,
            ),
          );
        } catch (reason) {
          failed = true;
          setFiles((current) =>
            current.map((file) =>
              file.id === item.id
                ? {
                    ...file,
                    error: reason instanceof Error ? reason.message : 'Photo could not be sent.',
                  }
                : file,
            ),
          );
        }
      }
      if (!failed) onDone();
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <div className="chat-photo-share">
      <p className="kg-muted">
        Photos you send here appear in the conversation and in the group’s Media history.
      </p>
      <ErrorBanner error={error} />
      <label className="kg-field">
        <span>{camera ? 'Take or choose a photo' : 'Choose photos'}</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture={camera ? 'environment' : undefined}
          multiple={!camera}
          disabled={busy}
          onChange={(event) => {
            const selected = [...(event.target.files ?? [])];
            if (
              selected.length > 10 ||
              selected.some(
                (file) =>
                  !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
                  !file.size ||
                  file.size > api.getRules()['media.maxImageBytes'],
              )
            ) {
              setError(
                new Error(
                  'Choose up to 10 JPEG, PNG or WebP photos, each within the image size limit.',
                ),
              );
              event.target.value = '';
              return;
            }
            setError(null);
            uploaded.current.clear();
            setFiles(selected.map((file) => ({ id: messageId(), file })));
          }}
        />
      </label>
      {camera && (
        <p className="kg-muted kg-small">
          On supported phones this opens the camera. Other browsers offer a file picker.
        </p>
      )}
      <div className="chat-photo-drafts">
        {files.map((item) => (
          <figure key={item.id}>
            <PhotoDraft file={item.file} />
            <figcaption>
              {item.file.name}
              {item.sent && <span>Sent</span>}
              {item.error && <p role="alert">{item.error}</p>}
            </figcaption>
          </figure>
        ))}
      </div>
      <button
        type="button"
        className="kg-btn kg-btn-primary"
        disabled={!files.some((file) => !file.sent) || busy}
        onClick={() => void send()}
      >
        {busy
          ? 'Sending photos...'
          : files.some((file) => file.error)
            ? 'Retry unsent photos'
            : `Send ${files.length || ''} photo${files.length === 1 ? '' : 's'}`}
      </button>
    </div>
  );
}

function ExpenseShare({
  groupId,
  share,
  onBusy,
  onDone,
}: {
  groupId: string;
  share: (kind: SharedKind, id: string) => Promise<void>;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const api = useExpenseApi();
  const groups = useGroupApi();
  const user = groups.getCurrentUser();
  const [saved, setSaved] = useState<Expense | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const members = useQuery({
    queryKey: ['members', groupId, user.id],
    queryFn: () => groups.listMembers(groupId, undefined, 100),
  });
  async function publish(expense: Expense) {
    setSaved(expense);
    setError(null);
    setBusy(true);
    onBusy(true);
    try {
      await share('EXPENSE', expense.id);
      onDone();
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  if (members.isPending) return <p role="status">Loading group members...</p>;
  if (members.error) return <ErrorBanner error={members.error} />;
  return (
    <>
      <p className="kg-muted">
        Save an expense and share it in the chat. It stays in the group’s Expenses history.
      </p>
      <ErrorBanner error={error} />
      {saved ? (
        <div className="kg-card">
          <h3>{saved.description}</h3>
          <p>{money(saved.totalCents)}</p>
          <p>Expense saved. Finish sharing it to the chat.</p>
          <button
            type="button"
            className="kg-btn kg-btn-primary"
            disabled={busy}
            onClick={() => void publish(saved)}
          >
            {busy ? 'Sharing...' : 'Retry sharing expense'}
          </button>
        </div>
      ) : (
        <ExpenseForm
          members={(members.data?.items ?? []).map((member) => ({
            id: member.userId,
            name: groups.getUserName(member.userId),
          }))}
          userId={user.id}
          onCancel={onDone}
          onSave={async (input) => {
            onBusy(true);
            try {
              const expense = await api.create(groupId, input);
              await publish(expense);
            } finally {
              onBusy(false);
            }
          }}
        />
      )}
    </>
  );
}

function ShareMap({
  groupId,
  share,
  onBusy,
  onDone,
}: {
  groupId: string;
  share: (kind: SharedKind, id: string) => Promise<void>;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="chat-share-map">
      <ErrorBanner error={error} />
      <p className="kg-muted">
        Send the group map to the chat. Live coordinates stay private to the group and expire when
        sharing ends.
      </p>
      <button
        type="button"
        className="kg-btn kg-btn-primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          onBusy(true);
          try {
            await share('LOCATION', groupId);
            onDone();
          } catch (reason) {
            setError(reason);
          } finally {
            setBusy(false);
            onBusy(false);
          }
        }}
      >
        {busy ? 'Sharing...' : 'Send location to chat'}
      </button>
    </div>
  );
}
