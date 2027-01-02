import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { AppearanceSelect, useAppearance } from './ThemeButton.tsx';
import { MessageReceipt } from '../features/chat/MessageReceipt.tsx';
import { ErrorBanner } from '../features/groups/components/ErrorBanner.tsx';
import { useSecureApi } from '../features/secure/api.tsx';
import {
  bubbleColors,
  bubbleText,
  defaultChatSettings,
  useChatSettings,
  wallpaperBackground,
  wallpapers,
  wallpaperUrl,
} from './chat-settings.ts';
import './settings.css';
import { NotificationsPage } from '../features/groups/pages/NotificationsPage.tsx';

const tabs: Array<{ id: string; label: string; icon: IconName }> = [
  { id: 'chat', label: 'Chat', icon: 'palette' },
  { id: 'appearance', label: 'Appearance', icon: 'sun' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' },
  { id: 'privacy', label: 'Privacy', icon: 'shield' },
  { id: 'account', label: 'Account', icon: 'lock' },
];

export function SettingsLayout({ userId, account }: { userId: string; account: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const active = tabs.some((tab) => tab.id === params.get('tab')) ? params.get('tab')! : 'chat';
  return (
    <section className="ws-settings-page">
      <header className="ws-settings-heading">
        <h1>Settings</h1>
        <p>Customize your Kokom messaging experience, themes and preferences</p>
      </header>
      <div className="ws-settings-tabs" role="tablist" aria-label="Settings sections">
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`settings-tab-${tab.id}`}
            aria-selected={active === tab.id}
            aria-controls={`settings-panel-${tab.id}`}
            tabIndex={active === tab.id ? 0 : -1}
            onClick={() => setParams({ tab: tab.id }, { replace: true })}
            onKeyDown={(event) => {
              const target =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? tabs.length - 1
                    : event.key === 'ArrowRight'
                      ? (index + 1) % tabs.length
                      : event.key === 'ArrowLeft'
                        ? (index + tabs.length - 1) % tabs.length
                        : -1;
              if (target < 0) return;
              event.preventDefault();
              const button =
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                  '[role="tab"]',
                )[target];
              button?.click();
              button?.focus();
            }}
          >
            <Icon name={tab.icon} size={17} />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`settings-panel-${tab.id}`}
          aria-labelledby={`settings-tab-${tab.id}`}
          hidden={active !== tab.id}
          className="ws-settings-panel"
        >
          {tab.id === 'chat' ? (
            <ChatThemePanel userId={userId} />
          ) : tab.id === 'appearance' ? (
            <div className="ws-settings-card">
              <h2>Appearance</h2>
              <p>Choose light or dark mode.</p>
              <AppearanceSelect />
            </div>
          ) : tab.id === 'notifications' ? (
            active === 'notifications' ? (
              <NotificationPanel userId={userId} />
            ) : null
          ) : tab.id === 'privacy' ? (
            <PrivacyPanel userId={userId} />
          ) : (
            <div className="ws-settings-card">{account}</div>
          )}
        </div>
      ))}
    </section>
  );
}

function ChatThemePanel({ userId }: { userId: string }) {
  const { settings, save } = useChatSettings(userId);
  const [draft, setDraft] = useState(settings);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const appearance = useAppearance();
  useEffect(() => {
    setDraft((old) => ({
      ...old,
      color: settings.color,
      wallpaper: settings.wallpaper,
      customUrl: settings.customUrl,
    }));
  }, [settings.color, settings.wallpaper, settings.customUrl]);
  const color = bubbleColors.find((entry) => entry.id === draft.color)!;
  const image = wallpaperUrl(draft.customUrl);
  function apply(reset = false) {
    setError('');
    setNotice('');
    if (!reset && image === null) {
      setError('Enter a complete HTTPS image URL, or leave the field empty.');
      return;
    }
    const next = reset
      ? {
          color: defaultChatSettings.color,
          wallpaper: defaultChatSettings.wallpaper,
          customUrl: '',
          themeApplied: false,
        }
      : { color: draft.color, wallpaper: draft.wallpaper, customUrl: image!, themeApplied: true };
    if (!save(next)) {
      setError('Your browser could not save these settings.');
      return;
    }
    if (reset) setDraft((old) => ({ ...old, ...next }));
    setNotice(reset ? 'Default chat theme restored.' : 'Chat theme applied.');
  }
  return (
    <section className="ws-settings-card ws-chat-theme-card">
      <h2>Chat Theme & Wallpapers</h2>
      <p>Select custom bubble colors and wallpaper patterns.</p>
      <span className="ws-settings-label">Live preview</span>
      <div
        className="ws-theme-preview"
        aria-label="Chat theme preview"
        style={{
          background:
            draft.wallpaper === 'clean' && !image && appearance !== 'dark'
              ? '#e5e4eb'
              : wallpaperBackground(draft.wallpaper, appearance === 'dark', image ?? ''),
        }}
      >
        <div className="ws-preview-row">
          <span className="ws-preview-avatar" />
          <div className="ws-preview-bubble">
            Hey! How does this wallpaper and bubble tone look?<small>10:45 AM</small>
          </div>
        </div>
        <div className="ws-preview-row ws-preview-own">
          <div
            className="ws-preview-bubble"
            style={{ background: color.color, color: bubbleText(color.color) }}
          >
            Loving this color palette! It feels clean and modern ✨
            <small>
              10:46 AM <MessageReceipt counts={{ recipients: 1, delivered: 1, seen: 0 }} />
            </small>
          </div>
        </div>
      </div>
      <fieldset className="ws-theme-fieldset">
        <legend className="ws-settings-label">Sent bubble colour</legend>
        <div className="ws-bubble-colors">
          {bubbleColors.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-label={`${entry.name} bubble colour`}
              aria-pressed={draft.color === entry.id}
              title={entry.name}
              style={{ background: entry.color, color: bubbleText(entry.color) }}
              onClick={() => {
                setDraft({ ...draft, color: entry.id });
                setNotice('');
              }}
            >
              {draft.color === entry.id && <Icon name="check" size={21} />}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="ws-theme-fieldset">
        <legend className="ws-settings-label">Wallpaper gallery</legend>
        <div className="ws-wallpaper-gallery">
          {wallpapers.map((paper) => (
            <button
              key={paper.id}
              type="button"
              aria-label={paper.name}
              aria-pressed={draft.wallpaper === paper.id && !draft.customUrl}
              onClick={() => {
                setDraft({ ...draft, wallpaper: paper.id, customUrl: '' });
                setError('');
                setNotice('');
              }}
            >
              <span style={{ background: wallpaperBackground(paper.id, appearance === 'dark') }}>
                {draft.wallpaper === paper.id && !draft.customUrl && (
                  <Icon name="check" size={14} />
                )}
              </span>
              <small>{paper.name}</small>
            </button>
          ))}
        </div>
      </fieldset>
      <label className="ws-wallpaper-url">
        <span className="ws-settings-label">Custom photo wallpaper (URL)</span>
        <input
          type="url"
          value={draft.customUrl}
          maxLength={2048}
          placeholder="https://images.unsplash.com/photo-..."
          aria-invalid={Boolean(error && image === null)}
          onChange={(event) => {
            setDraft({ ...draft, customUrl: event.target.value });
            setError('');
            setNotice('');
          }}
        />
      </label>
      {error && (
        <p className="ws-settings-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="ws-settings-notice" role="status">
          {notice}
        </p>
      )}
      <footer className="ws-theme-actions">
        <button type="button" className="ws-reset-theme" onClick={() => apply(true)}>
          <Icon name="reset" size={16} />
          Reset to Default
        </button>
        <button type="button" className="ki-btn" onClick={() => apply()}>
          Apply Theme
        </button>
      </footer>
    </section>
  );
}

function PrivacyPanel({ userId }: { userId: string }) {
  const { settings, save } = useChatSettings(userId);
  const [error, setError] = useState('');
  return (
    <section className="ws-settings-card">
      <h2>Privacy</h2>
      <label className="ws-settings-toggle">
        <span>
          <strong>Hide message previews</strong>
          <small>Keep message text out of the chat list on this device.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.hidePreviews}
          onChange={(event) =>
            setError(
              save({ hidePreviews: event.target.checked })
                ? ''
                : 'Your browser could not save this preference.',
            )
          }
        />
      </label>
      <p>Private conversations use end-to-end encryption.</p>
      <Link to="/private">Open private conversations</Link>
      {error && (
        <p role="alert" className="ws-settings-error">
          {error}
        </p>
      )}
    </section>
  );
}

function NotificationPanel({ userId }: { userId: string }) {
  const { settings, save } = useChatSettings(userId);
  const api = useSecureApi();
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<unknown>();
  const native = (window as Window & { KokomAndroid?: { requestPushToken(): void } }).KokomAndroid;
  const supported =
    Boolean(native) ||
    ('Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window);
  useEffect(() => {
    const register = (event: Event) => {
      const token = (event as CustomEvent).detail?.token;
      if (typeof token === 'string')
        void api
          .nativePush(token)
          .then(() => setNotice('Android message notifications enabled.'))
          .catch(setError);
    };
    window.addEventListener('kokom-native-push', register);
    return () => window.removeEventListener('kokom-native-push', register);
  }, [api]);
  async function enable() {
    if (working) return;
    setWorking(true);
    setError(undefined);
    setNotice('');
    try {
      if (native) {
        native.requestPushToken();
        setNotice('Notification permission requested.');
        return;
      }
      if (!supported) throw new Error('Notifications are not supported in this browser.');
      if ((await Notification.requestPermission()) !== 'granted')
        throw new Error('Allow notifications in your browser settings to enable message alerts.');
      const { publicKey } = await api.pushKey();
      const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')), (char) =>
        char.charCodeAt(0),
      );
      const registration = await navigator.serviceWorker.register('/kokom-worker.js', {
        scope: '/',
      });
      await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: bytes,
        }));
      await api.subscribe(subscription.toJSON());
      setNotice('Message notifications enabled on this device.');
    } catch (cause) {
      setError(cause);
    } finally {
      setWorking(false);
    }
  }
  return (
    <section className="ws-settings-card">
      <h2>Notifications</h2>
      <label className="ws-settings-toggle">
        <span>
          <strong>Incoming call alerts</strong>
          <small>Show and ring for incoming calls on this device.</small>
        </span>
        <input
          type="checkbox"
          checked={settings.callAlerts}
          onChange={(event) =>
            setError(
              save({ callAlerts: event.target.checked })
                ? undefined
                : new Error('Your browser could not save this preference.'),
            )
          }
        />
      </label>
      <div className="ws-settings-notification">
        <div>
          <strong>Private message notifications</strong>
          <p>Get alerts for encrypted messages when Kokom is in the background.</p>
        </div>
        <button
          className="ki-btn ki-btn-secondary"
          type="button"
          disabled={working || !supported}
          onClick={() => void enable()}
        >
          {working ? 'Enabling…' : 'Enable notifications'}
        </button>
      </div>
      {!supported && <p>This browser does not support background notifications.</p>}
      <div className="ws-settings-inbox">
        <NotificationsPage embedded />
      </div>
      <ErrorBanner error={error} onDismiss={() => setError(undefined)} />
      {notice && (
        <p role="status" className="ws-settings-notice">
          {notice}
        </p>
      )}
    </section>
  );
}
