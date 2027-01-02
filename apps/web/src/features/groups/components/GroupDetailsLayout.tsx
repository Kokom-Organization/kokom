import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import { Icon } from '../../../ui/Icon.tsx';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from './ErrorBanner.tsx';
import { InviteModal } from './InviteModal.tsx';
import { useStartCall } from '../../calls/useStartCall.ts';
import { Avatar } from '../../../ui/Avatar.tsx';

export function GroupDetailsLayout({
  children,
  financialFallback = false,
}: {
  children: ReactNode;
  financialFallback?: boolean;
}) {
  const { id = '' } = useParams();
  const call = useStartCall(id);
  const api = useGroupApi();
  const user = api.getCurrentUser();
  const [inviteOpen, setInviteOpen] = useState(false);
  const group = useQuery({
    queryKey: ['group', id, user.id],
    queryFn: () => api.getGroup(id),
    enabled: Boolean(id),
  });
  const members = useQuery({
    queryKey: ['members', id, user.id],
    queryFn: () => api.listMembers(id, undefined, 100),
    enabled: Boolean(group.data),
  });
  if (group.isPending) return <p role="status">Loading group details...</p>;
  if (
    !group.data &&
    financialFallback &&
    group.error &&
    'status' in group.error &&
    Number(group.error.status) === 403
  )
    return (
      <section className="kg-page">
        <Link to="/groups" className="kg-link">
          My groups
        </Link>
        <h1>Financial history</h1>
        {children}
      </section>
    );
  if (!group.data)
    return (
      <section className="kg-page">
        <ErrorBanner error={group.error} />
        <Link to="/groups">Back to my groups</Link>
      </section>
    );
  const data = group.data;
  const canInvite = data.ownerId === user.id && !data.disbandedAt;
  const initials = data.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase();
  return (
    <section className="group-space" aria-label="Group details">
      <div className="group-space-top">
        <Link to={`/groups/${id}`} className="group-back">
          <span aria-hidden="true">
            <Icon name="back" />
          </span>
          Back to chat
        </Link>
        <Link to="/groups" className="group-all">
          My groups
        </Link>
      </div>
      <header className="group-profile">
        <Avatar image={data.avatarUrl} name={data.name} className="group-profile-avatar" decorative>
          {initials}
        </Avatar>
        <h1>{data.name}</h1>
        <p className="group-profile-meta">
          Group
          {members.data
            ? ` · ${members.data.items.length}${members.data.nextCursor ? '+' : ''} members`
            : members.isPending
              ? ' · Loading members...'
              : ''}
        </p>
        {data.disbandedAt && <span className="kg-badge kg-badge-muted">Read-only group</span>}
        <nav className="group-actions" aria-label="Group actions">
          <Link to={`/groups/${id}`}>
            <span>
              <Icon name="chat" size={23} />
            </span>
            Message
          </Link>
          <button
            type="button"
            aria-label="Call group"
            disabled={Boolean(data.disbandedAt) || call.isPending}
            onClick={call.start}
          >
            <span>
              <Icon name="call" size={23} />
            </span>
            {call.isPending ? 'Calling…' : 'Call'}
          </button>
          <Link to={`/groups/${id}/expenses`}>
            <span>
              <Icon name="wallet" size={23} />
            </span>
            Expenses
          </Link>
          {canInvite ? (
            <button type="button" onClick={() => setInviteOpen(true)}>
              <span>
                <Icon name="plus" size={23} />
              </span>
              Invite
            </button>
          ) : (
            <Link to={`/groups/${id}/events`}>
              <span>
                <Icon name="calendar" size={23} />
              </span>
              Events
            </Link>
          )}
        </nav>
        <ErrorBanner error={call.error} onDismiss={call.reset} />
      </header>
      <nav className="group-tabs" aria-label="Group sections">
        {['members', 'photos', 'expenses', 'events', 'location', 'settings'].map((tab) => (
          <NavLink key={tab} end to={`/groups/${id}/${tab}`}>
            {tab === 'photos' ? 'Media' : tab.charAt(0).toUpperCase() + tab.slice(1)}
          </NavLink>
        ))}
      </nav>
      <div className="group-space-content" key={id}>
        {children}
      </div>
      {inviteOpen && (
        <InviteModal groupId={id} groupName={data.name} onClose={() => setInviteOpen(false)} />
      )}
    </section>
  );
}
