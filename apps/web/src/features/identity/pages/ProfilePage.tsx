import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIdentityApi } from '../context.tsx';
import type { IdentityUser } from '../types.ts';
import { SettingsLayout } from '../../../workspace/SettingsLayout.tsx';
import { Toast } from '../../../workspace/components.tsx';
import { ErrorBanner } from '../../groups/components/ErrorBanner.tsx';

export function SettingsPage() {
  const api = useIdentityApi();
  const me = useQuery({ queryKey: ['identity', 'me'], queryFn: () => api.getMe() });
  if (me.isPending)
    return (
      <p className="ki-muted" role="status">
        Loading settings…
      </p>
    );
  if (!me.data)
    return (
      <section className="ki-page">
        <h1>Settings</h1>
        <ErrorBanner error={me.error} />
        <button className="ki-btn ki-btn-secondary" onClick={() => void me.refetch()}>
          Try again
        </button>
      </section>
    );
  return (
    <SettingsLayout
      key={me.data.id}
      userId={me.data.id}
      account={<AccountSettings user={me.data} />}
    />
  );
}

export function AccountSettings({ user }: { user: IdentityUser }) {
  const api = useIdentityApi();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<unknown>();
  const changed = name.trim() !== user.name || phone.trim() !== (user.phone ?? '');

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || loggingOut || !changed || !name.trim()) return;
    setSaving(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const updated = await api.updateMe({ name: name.trim(), phone: phone.trim() || null });
      client.setQueryData(['identity', 'me'], updated);
      setName(updated.name);
      setPhone(updated.phone ?? '');
      setNotice('Profile saved.');
    } catch (cause) {
      setError(cause);
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    if (loggingOut || saving) return;
    setLoggingOut(true);
    setError(undefined);
    try {
      await api.logout();
      client.clear();
      navigate('/login', { replace: true });
    } catch (cause) {
      setError(cause);
      setLoggingOut(false);
    }
  }

  return (
    <section className="ki-page ws-settings-account">
      <div className="ki-header-row">
        <div>
          <h2>Account</h2>
          <p className="ki-muted">{user.email}</p>
        </div>
        <button
          type="button"
          className="ki-btn ki-btn-secondary"
          disabled={loggingOut || saving}
          onClick={() => void logout()}
        >
          {loggingOut ? 'Logging out…' : 'Log out'}
        </button>
      </div>
      <ErrorBanner error={error} onDismiss={() => setError(undefined)} />
      {notice && <Toast message={notice} onDismiss={() => setNotice(undefined)} />}
      <form className="ki-card ki-form" onSubmit={save}>
        <h2>Profile</h2>
        <div className="ki-grid-2">
          <div className="ki-field">
            <label htmlFor="ki-prof-name">Name</label>
            <input
              id="ki-prof-name"
              autoComplete="name"
              required
              maxLength={120}
              value={name}
              disabled={saving || loggingOut}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="ki-field">
            <label htmlFor="ki-prof-phone">Phone (optional)</label>
            <input
              id="ki-prof-phone"
              type="tel"
              autoComplete="tel"
              minLength={5}
              maxLength={32}
              value={phone}
              disabled={saving || loggingOut}
              onChange={(event) => setPhone(event.target.value)}
            />
          </div>
        </div>
        <div className="ki-actions">
          <button
            type="submit"
            className="ki-btn"
            disabled={saving || loggingOut || !changed || !name.trim()}
          >
            {saving ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </section>
  );
}
