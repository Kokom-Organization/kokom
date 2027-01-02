import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useIdentityApi } from '../features/identity/context.tsx';
import { AccountSettings } from '../features/identity/pages/ProfilePage.tsx';
import { ErrorBanner } from '../features/groups/components/ErrorBanner.tsx';
import { Icon } from '../ui/Icon.tsx';
import { useWorkspaceGroups } from './groups.ts';
import './profile.css';

export function ProfilePage() {
  const api = useIdentityApi();
  const client = useQueryClient();
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['identity', 'me'], queryFn: () => api.getMe() });
  const groups = useWorkspaceGroups();
  const [editing, setEditing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<unknown>();
  const user = me.data;

  async function signOut() {
    setSigningOut(true);
    setError(undefined);
    try {
      await api.logout();
      client.clear();
      navigate('/login', { replace: true });
    } catch (cause) {
      setError(cause);
      setSigningOut(false);
    }
  }

  if (me.isPending) return <p role="status">Loading profile…</p>;
  if (!user)
    return (
      <section className="ws-profile-page">
        <h1>Profile</h1>
        <ErrorBanner error={me.error} />
        <button className="ki-btn" onClick={() => void me.refetch()}>
          Try again
        </button>
      </section>
    );

  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  const active = groups.groups.filter((group) => !group.disbandedAt).length;
  return (
    <div className="ws-profile-page">
      <section className="ws-profile-card" aria-labelledby="profile-name">
        <div className="ws-profile-cover">
          <span className="ws-profile-badge">
            <Icon name="spark" size={14} />
            Kokom Profile
          </span>
        </div>
        <div className="ws-profile-details">
          <div className="ws-profile-toolbar">
            <span className="ws-profile-avatar" aria-label={`${user.name}'s avatar`}>
              {initials}
            </span>
            <button
              className="ki-btn"
              onClick={() => setEditing(!editing)}
              aria-expanded={editing}
              aria-controls="profile-editor"
            >
              <Icon name={editing ? 'close' : 'user'} size={16} />
              {editing ? 'Close editor' : 'Edit Profile'}
            </button>
          </div>
          <h1 id="profile-name">{user.name}</h1>
          <p className="ws-profile-email">{user.email}</p>
          <p className="ws-profile-intro">
            Your corner of Kokom. Stay connected with your circles.
          </p>
          <div className="ws-profile-stats">
            <Link to="/groups">
              <strong>
                {groups.isPending || groups.isError
                  ? '—'
                  : `${groups.hasNextPage ? '≥ ' : ''}${groups.groups.length}`}
              </strong>
              <span>Groups</span>
            </Link>
            <Link to="/groups">
              <strong>
                {groups.isPending || groups.isError
                  ? '—'
                  : `${groups.hasNextPage ? '≥ ' : ''}${active}`}
              </strong>
              <span>Active group chats</span>
            </Link>
          </div>
          <ErrorBanner error={groups.error} />
          {editing && (
            <div id="profile-editor" className="ws-profile-editor">
              <AccountSettings key={user.id} user={user} />
            </div>
          )}
        </div>
      </section>
      <section
        className="ws-profile-card ws-profile-information"
        aria-labelledby="profile-account-heading"
      >
        <h2 id="profile-account-heading">Account Information</h2>
        <dl>
          <div>
            <dt>
              <Icon name="invite" size={16} />
              Email Address
            </dt>
            <dd>{user.email}</dd>
          </div>
          {user.phone && (
            <div>
              <dt>
                <Icon name="call" size={16} />
                Phone
              </dt>
              <dd>{user.phone}</dd>
            </div>
          )}
          {user.region && (
            <div>
              <dt>
                <Icon name="map" size={16} />
                Region
              </dt>
              <dd>{user.region}</dd>
            </div>
          )}
          {user.organization && (
            <div>
              <dt>
                <Icon name="groups" size={16} />
                Organization
              </dt>
              <dd>{user.organization}</dd>
            </div>
          )}
        </dl>
        <ErrorBanner error={error} onDismiss={() => setError(undefined)} />
        <div className="ws-profile-session">
          <div>
            <strong>Active Session</strong>
            <p>Signed in on this browser</p>
          </div>
          <button
            className="ws-profile-signout"
            disabled={signingOut}
            onClick={() => void signOut()}
          >
            {signingOut ? 'Signing out…' : 'Sign Out'}
          </button>
        </div>
      </section>
      <section
        className="ws-profile-card ws-profile-danger"
        aria-labelledby="profile-danger-heading"
      >
        <h2 id="profile-danger-heading">
          <Icon name="shield" size={17} />
          Danger Zone
        </h2>
        <strong>Delete Account</strong>
        <p>
          To request account deletion, contact your administrator. Self-service deletion is not
          available yet.
        </p>
      </section>
    </div>
  );
}
