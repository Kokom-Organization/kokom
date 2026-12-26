import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { InviteModal } from '../components/InviteModal.tsx';

export function GroupDashboardPage() {
  const { id = '' } = useParams();
  const api = useGroupApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = api.getCurrentUser();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const groupQuery = useQuery({
    queryKey: ['group', id, user.id],
    queryFn: () => api.getGroup(id),
    enabled: Boolean(id),
  });

  const membersQuery = useQuery({
    queryKey: ['members', id, user.id],
    queryFn: () => api.listMembers(id, undefined, 50),
    enabled: Boolean(id) && Boolean(groupQuery.data),
  });

  const renameMutation = useMutation({
    mutationFn: () => api.renameGroup(id, newName),
    onSuccess: (updated) => {
      setNewName('');
      setActionMessage(`Renamed group to "${updated.name}".`);
      void queryClient.invalidateQueries({ queryKey: ['group', id] });
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
  });

  const leaveMutation = useMutation({
    mutationFn: () => api.leaveGroup(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      navigate('/groups');
    },
  });

  if (groupQuery.isLoading) {
    return (
      <section className="kg-page">
        <p className="kg-muted">Loading group dashboard...</p>
      </section>
    );
  }

  if (groupQuery.error || !groupQuery.data) {
    return (
      <section className="kg-page">
        <ErrorBanner error={groupQuery.error} />
        <Link to="/groups" className="kg-btn kg-btn-secondary">
          ← Back to My Groups
        </Link>
      </section>
    );
  }

  const group = groupQuery.data;
  const isOwner = group.ownerId === user.id;
  const memberCount = membersQuery.data?.items.length ?? api.getGroupMemberCount(group.id);
  const storageMb = (api.getGroupStorageBytes(group.id) / 1024 / 1024).toFixed(2);

  function handleRename(event: FormEvent) {
    event.preventDefault();
    setActionMessage(null);
    renameMutation.mutate();
  }

  return (
    <section className="kg-page">
      <div className="kg-row-between">
        <div>
          <Link to="/groups" className="kg-link kg-small">
            ← My Groups
          </Link>
          <div className="kg-row">
            <h1>{group.name}</h1>
            {group.disbandedAt && <span className="kg-badge kg-badge-danger">Disbanded</span>}
          </div>
          <p className="kg-muted">
            Owner: <strong>{api.getUserName(group.ownerId)}</strong> • Created{' '}
            {new Date(group.createdAt).toLocaleDateString()}
          </p>
        </div>
        <div className="kg-row">
          {isOwner && !group.disbandedAt && (
            <button
              type="button"
              className="kg-btn kg-btn-primary"
              onClick={() => setInviteOpen(true)}
            >
              + Invite Members
            </button>
          )}
          <button
            type="button"
            className="kg-btn kg-btn-danger"
            disabled={leaveMutation.isPending}
            onClick={() => leaveMutation.mutate()}
          >
            Leave Group
          </button>
        </div>
      </div>

      <ErrorBanner error={renameMutation.error ?? leaveMutation.error} />
      {actionMessage && <div className="kg-alert kg-alert-success">{actionMessage}</div>}

      <div className="kg-card-grid">
        <div className="kg-card">
          <h3>Group chat</h3>
          <p className="kg-muted">Text messages and voice notes, together in one place.</p>
          <Link to={`/groups/${group.id}`} className="kg-btn kg-btn-primary">
            Open Chat
          </Link>
        </div>
        <div className="kg-card">
          <h3>Expenses</h3>
          <p className="kg-muted">Shared purchases, balances and repayments.</p>
          <Link to={`/groups/${group.id}/expenses`} className="kg-btn kg-btn-secondary">
            Open Expenses
          </Link>
        </div>
        <div className="kg-card">
          <h3>Group Calls</h3>
          <p className="kg-muted">Audio, video and call history.</p>
          <Link to={`/groups/${group.id}/calls`} className="kg-btn kg-btn-secondary">
            Open Calls
          </Link>
        </div>
        <div className="kg-card">
          <h3>Location</h3>
          <p className="kg-muted">Share your location and meeting pins.</p>
          <Link to={`/groups/${group.id}/location`} className="kg-btn kg-btn-secondary">
            Open Map
          </Link>
        </div>
        <div className="kg-card">
          <h3>Members</h3>
          <p className="kg-stat">
            {memberCount} / {api.getRules()['group.maxSize']}
          </p>
          <Link to={`/groups/${group.id}/members`} className="kg-btn kg-btn-secondary">
            Manage Members
          </Link>
        </div>
        <div className="kg-card">
          <h3>Shared Photos</h3>
          <p className="kg-stat">{storageMb} MB</p>
          <Link to={`/groups/${group.id}/photos`} className="kg-btn kg-btn-secondary">
            Open Gallery
          </Link>
        </div>
        <div className="kg-card">
          <h3>Events</h3>
          <p className="kg-muted">Plan hangouts, RSVPs, and call the group.</p>
          <Link to={`/groups/${group.id}/events`} className="kg-btn kg-btn-secondary">
            Open Events
          </Link>
        </div>
        <div className="kg-card">
          <h3>Notifications</h3>
          <p className="kg-muted">In-app join, photo, and ownership updates.</p>
          <Link to="/notifications" className="kg-btn kg-btn-secondary">
            View Notifications
          </Link>
        </div>
      </div>

      {!group.disbandedAt && (
        <form className="kg-card kg-form kg-mt" onSubmit={handleRename}>
          <h3>Rename Group</h3>
          <div className="kg-row">
            <input
              type="text"
              placeholder={group.name}
              value={newName}
              maxLength={120}
              onChange={(event) => setNewName(event.target.value)}
              required
            />
            <button
              type="submit"
              className="kg-btn kg-btn-primary"
              disabled={renameMutation.isPending}
            >
              {renameMutation.isPending ? 'Saving...' : 'Save name'}
            </button>
          </div>
        </form>
      )}

      {inviteOpen && (
        <InviteModal
          groupId={group.id}
          groupName={group.name}
          onClose={() => setInviteOpen(false)}
        />
      )}
    </section>
  );
}
