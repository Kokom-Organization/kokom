import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGroupApi } from '../groups/context.tsx';
import { useCallApi } from './context.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { matchIncomingCall, RING_WINDOW_MS, type IncomingCall } from './incoming.ts';
import { useCallRinger } from './useCallRinger.ts';
import { useSecureApi } from '../secure/api.tsx';
import { useChatSettings } from '../../workspace/chat-settings.ts';

export function IncomingCallBanner() {
  const groups = useGroupApi(),
    calls = useCallApi(),
    location = useLocation(),
    navigate = useNavigate();
  const secure = useSecureApi();
  const privateRooms = useRef(new Set<string>());
  const userId = groups.getCurrentUser().id,
    key = `kokom.dismissed-calls.${userId}`;
  const { settings } = useChatSettings(userId);
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? '[]');
      return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  });
  const [error, setError] = useState(''),
    [clock, setClock] = useState(Date.now());
  const names = useRef(new Map<string, string>()),
    dialog = useRef<HTMLDivElement>(null);
  const inCall = /^\/(groups|private)\/[^/]+\/calls\/[^/]+/.test(location.pathname);
  const query = useQuery({
    queryKey: ['incoming-call-alerts', userId],
    staleTime: 0,
    enabled: !inCall && settings.callAlerts,
    queryFn: async () => {
      const notifications = await groups.listNotifications(undefined, 50),
        now = Date.now();
      const notices = notifications.items.map((notification) => {
        if (notification.title !== 'Incoming private call') return notification;
        try {
          const roomId = JSON.parse(notification.body).roomId;
          if (!/^[a-f0-9-]{36}$/i.test(roomId)) return notification;
          privateRooms.current.add(roomId);
          return { ...notification, groupId: roomId, title: 'Incoming call' };
        } catch {
          return notification;
        }
      });
      const candidates = notices.filter(
        (n) =>
          n.title === 'Incoming call' &&
          !n.readAt &&
          n.groupId &&
          now - Date.parse(n.createdAt) < RING_WINDOW_MS,
      );
      const ids = [...new Set(candidates.map((n) => n.groupId!))].slice(0, 3);
      const result: IncomingCall[] = [];
      await Promise.all(
        ids.map(async (id) => {
          try {
            const history = await calls.history(id);
            if (!names.current.has(id))
              names.current.set(
                id,
                privateRooms.current.has(id)
                  ? (await secure.audience(id))
                      .filter((p) => p.userId !== userId)
                      .map((p) => p.name)
                      .join(', ')
                  : (await groups.getGroup(id)).name,
              );
            for (const notification of candidates.filter((n) => n.groupId === id)) {
              const call = matchIncomingCall(notification, history.items, now, userId, []);
              if (call && !result.some((item) => item.call.id === call.id))
                result.push({ notification, call, groupName: names.current.get(id)! });
            }
          } catch {
            /* Unavailable/removed groups never create a ringing popup. */
          }
        }),
      );
      return result.sort((a, b) =>
        b.notification.createdAt.localeCompare(a.notification.createdAt),
      );
    },
    refetchInterval: 3000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const incoming =
    inCall || query.isError || !settings.callAlerts
      ? undefined
      : query.data?.find(
          (item) =>
            !dismissed.includes(item.call.id) &&
            clock - Date.parse(item.notification.createdAt) < RING_WINDOW_MS &&
            Date.parse(item.call.expiresAt) > clock,
        );
  const ringer = useCallRinger(incoming?.call.id);
  function acknowledge(item: IncomingCall) {
    ringer.silence();
    setError('');
    setDismissed((old) => {
      const next = [...old, item.call.id].slice(-100);
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Memory dismissal still works. */
      }
      return next;
    });
    void groups
      .markNotificationRead(item.notification.id)
      .catch(() =>
        setError(
          'Your response was saved on this tab, but the notification could not be marked read.',
        ),
      );
  }
  function answer(item: IncomingCall) {
    acknowledge(item);
    navigate(
      `/${privateRooms.current.has(item.call.groupId) ? 'private' : 'groups'}/${item.call.groupId}/calls/${item.call.id}?video=${item.call.videoEnabled ? '1' : '0'}`,
      { state: { autoJoin: true } },
    );
  }
  const permission = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  useEffect(() => {
    if (!incoming || permission !== 'granted' || document.visibilityState === 'visible') return;
    let notice: Notification | undefined;
    try {
      notice = new Notification(`Incoming ${incoming.call.videoEnabled ? 'video' : 'audio'} call`, {
        body: `${incoming.groupName} is calling. Open Kokom to answer.`,
        tag: `kokom-call-${incoming.call.id}`,
        silent: true,
      });
      notice.onclick = () => {
        window.focus();
        notice?.close();
      };
    } catch {
      /* Some browsers require service-worker notifications. */
    }
    return () => notice?.close();
  }, [incoming?.call.id, permission]);
  useEffect(() => {
    if (!incoming) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.querySelector<HTMLButtonElement>('[data-answer]')?.focus();
    const title = document.title;
    document.title = `Incoming call · ${incoming.groupName}`;
    return () => {
      document.title = title;
      previous?.focus();
    };
  }, [incoming?.call.id]);
  return (
    <>
      {error && (
        <p className="ic-response-error" role="status">
          {error}
        </p>
      )}
      {!inCall && query.isError && (
        <p className="ic-response-error" role="status">
          Call alerts are temporarily offline. Reconnecting…
        </p>
      )}
      {incoming && (
        <div className="ic-backdrop">
          <div
            ref={dialog}
            className="ic-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="incoming-call-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                ringer.silence();
                return;
              }
              if (event.key !== 'Tab') return;
              const buttons = [
                ...(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ??
                  []),
              ];
              const first = buttons[0],
                last = buttons.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }}
          >
            <div className="ic-ring-avatar">
              <span />
              <span />
              <div>{incoming.groupName.slice(0, 2).toUpperCase()}</div>
            </div>
            <p className="ic-eyebrow">YOUR PEOPLE ARE CALLING</p>
            <h2 id="incoming-call-title">Incoming group call</h2>
            <h3>{incoming.groupName}</h3>
            <p className="ic-mode">
              <Icon name={incoming.call.videoEnabled ? 'video' : 'call'} />
              {incoming.call.videoEnabled ? 'Video call' : 'Audio call'}
            </p>
            <div className="ic-actions">
              <button className="ic-decline" onClick={() => acknowledge(incoming)}>
                <span>
                  <Icon name="call" size={26} />
                </span>
                Decline
              </button>
              <button data-answer className="ic-answer" onClick={() => answer(incoming)}>
                <span>
                  <Icon name={incoming.call.videoEnabled ? 'video' : 'call'} size={26} />
                </span>
                Answer call
              </button>
            </div>
            <p className="ic-privacy">
              Your microphone turns on when you answer.
              <br />
              Your camera stays off until you enable it.
            </p>
            {ringer.ready ? (
              <button className="ic-sound" onClick={ringer.silence} disabled={ringer.muted}>
                {ringer.muted ? 'Ringing silenced' : 'Silence ringing'}
              </button>
            ) : (
              <button className="ic-sound" onClick={() => void ringer.enable()}>
                Enable ringing sound
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
