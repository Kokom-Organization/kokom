import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { ConfirmAction } from '../components/ConfirmAction.tsx';
import { InviteModal } from '../components/InviteModal.tsx';
import { Icon } from '../../../ui/Icon.tsx';
import { Avatar } from '../../../ui/Avatar.tsx';

export function MembersPage({ embedded = false }: { embedded?: boolean }) {
  const { id = '' } = useParams();
  const api = useGroupApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = api.getCurrentUser();
  const [search, setSearch] = useState('');
  const [action, setAction] = useState<{
    kind: 'remove' | 'transfer' | 'leave';
    userId?: string;
  } | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const groupQuery = useQuery({
    queryKey: ['group', id, user.id],
    queryFn: () => api.getGroup(id),
    enabled: Boolean(id),
  });

  const membersQuery = useInfiniteQuery({
    queryKey: ['members', id, user.id, 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.listMembers(id, pageParam, 50),
    getNextPageParam: (page) => page.nextCursor || undefined,
    enabled: Boolean(id),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => api.removeMember(id, userId),
    onSuccess: (_res, userId) => {
      setAction(null);
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      setNotice(`Removed ${api.getUserName(userId)}.`);
      void queryClient.invalidateQueries({ queryKey: ['members', id] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const transferMutation = useMutation({
    mutationFn: (newOwnerId: string) => api.transferOwnership(id, newOwnerId),
    onSuccess: (_res, newOwnerId) => {
      setAction(null);
      setNotice(`Transferred ownership to ${api.getUserName(newOwnerId)}.`);
      void queryClient.invalidateQueries({ queryKey: ['group', id] });
      void queryClient.invalidateQueries({ queryKey: ['members', id] });
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const leaveMutation = useMutation({
    mutationFn: () => api.leaveGroup(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      navigate('/groups');
    },
  });

  const group = groupQuery.data;
  const members = membersQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const visible = members.filter((member) =>
    api.getUserName(member.userId).toLowerCase().includes(search.toLowerCase()),
  );
  const isOwner = group?.ownerId === user.id;

  return (
    <section className="kg-page">
      {!embedded && (
        <div className="kg-row-between">
          <div>
            <Link to={`/groups/${id}`} className="kg-link kg-small">
              ← Back to Dashboard
            </Link>
            <h1>Members — {group?.name ?? '...'}</h1>
            <p className="kg-muted">
              {members.length}
              {membersQuery.hasNextPage ? '+' : ''} members - Invite friends and manage your group
            </p>
          </div>
          <div className="kg-row">
            {isOwner && !group?.disbandedAt && (
              <button
                type="button"
                className="kg-btn kg-btn-primary"
                onClick={() => setInviteOpen(true)}
              >
                + Invite
              </button>
            )}
            <button
              type="button"
              className="kg-btn kg-btn-danger"
              disabled={!group || isOwner || Boolean(group.disbandedAt) || leaveMutation.isPending}
              onClick={() => setAction({ kind: 'leave' })}
            >
              Leave Group
            </button>
          </div>
        </div>
      )}

      <ErrorBanner
        error={
          groupQuery.error ??
          membersQuery.error ??
          removeMutation.error ??
          transferMutation.error ??
          leaveMutation.error
        }
      />
      {notice && <div className="kg-alert kg-alert-success">{notice}</div>}

      {isOwner && !embedded && (
        <p className="kg-muted">To leave this group, first make another member the owner.</p>
      )}
      <div className="group-members-toolbar">
        {embedded && (
          <h2>
            Members{' '}
            <span>
              {members.length}
              {membersQuery.hasNextPage ? '+' : ''}
            </span>
          </h2>
        )}
        <label className="group-member-search">
          <Icon name="search" size={18} />
          <input
            type="search"
            aria-label="Find a member"
            value={search}
            placeholder="Search by name"
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      {membersQuery.isLoading && <p role="status">Loading members...</p>}
      {!membersQuery.isLoading && !membersQuery.error && visible.length === 0 && (
        <p className="kg-muted">{search ? 'No members match this name.' : 'No members to show.'}</p>
      )}
      <div className="group-members-list">
        {isOwner && !group?.disbandedAt && (
          <button type="button" className="group-add-member" onClick={() => setInviteOpen(true)}>
            <span className="group-member-avatar">
              <Icon name="plus" size={22} />
            </span>
            <span>Add members</span>
          </button>
        )}
        <ul className="kg-list">
          {visible.map((member) => {
            const isSelf = member.userId === user.id;
            return (
              <li key={member.id} className="group-member-row">
                <Avatar
                  image={member.avatarUrl}
                  name={api.getUserName(member.userId)}
                  decorative
                  className={`group-member-avatar ${member.role === 'OWNER' ? 'is-owner' : ''}`}
                >
                  {api
                    .getUserName(member.userId)
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part.charAt(0))
                    .join('')
                    .toUpperCase()}
                </Avatar>
                <div className="group-member-name">
                  <strong>
                    {api.getUserName(member.userId)} {isSelf ? '(You)' : ''}
                  </strong>
                  <div className="kg-muted kg-small">
                    Joined {new Date(member.joinedAt).toLocaleDateString()}
                  </div>
                </div>
                <div className="group-member-controls">
                  <span
                    className={`kg-badge ${member.role === 'OWNER' ? 'kg-badge-ok' : 'kg-badge-muted'}`}
                  >
                    {member.role === 'OWNER' ? 'Group owner' : 'Member'}
                  </span>
                  {isOwner && !isSelf && !group?.disbandedAt && (
                    <details className="group-member-menu">
                      <summary aria-label={`Manage ${api.getUserName(member.userId)}`}>
                        <Icon name="more" size={21} />
                      </summary>
                      <div>
                        <button
                          type="button"
                          className="kg-btn kg-btn-secondary"
                          disabled={transferMutation.isPending}
                          onClick={(event) => {
                            event.currentTarget.closest('details')?.removeAttribute('open');
                            setAction({ kind: 'transfer', userId: member.userId });
                          }}
                        >
                          Make Owner
                        </button>
                        <button
                          type="button"
                          className="kg-btn kg-btn-danger"
                          disabled={removeMutation.isPending}
                          onClick={(event) => {
                            event.currentTarget.closest('details')?.removeAttribute('open');
                            setAction({ kind: 'remove', userId: member.userId });
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </details>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {membersQuery.hasNextPage && (
        <button
          type="button"
          className="kg-btn kg-btn-secondary kg-mt"
          disabled={membersQuery.isFetchingNextPage}
          onClick={() => void membersQuery.fetchNextPage()}
        >
          Load more members
        </button>
      )}
      {action && (
        <ConfirmAction
          title={
            action.kind === 'leave'
              ? 'Leave this group?'
              : action.kind === 'transfer'
                ? 'Change group owner?'
                : 'Remove this member?'
          }
          label={
            action.kind === 'leave'
              ? 'Leave group'
              : action.kind === 'transfer'
                ? 'Make owner'
                : 'Remove member'
          }
          pending={
            removeMutation.isPending || transferMutation.isPending || leaveMutation.isPending
          }
          onClose={() => setAction(null)}
          onConfirm={() => {
            const closeOnError = { onError: () => setAction(null) };
            if (action.kind === 'leave') leaveMutation.mutate(undefined, closeOnError);
            else if (action.kind === 'transfer')
              transferMutation.mutate(action.userId!, closeOnError);
            else removeMutation.mutate(action.userId!, closeOnError);
          }}
        >
          {action.kind === 'leave'
            ? 'You will need a new invite to join again.'
            : action.kind === 'transfer'
              ? `${api.getUserName(action.userId!)} will manage this group. You will become a regular member.`
              : `${api.getUserName(action.userId!)} will lose access to this group.`}
        </ConfirmAction>
      )}
      {inviteOpen && group && (
        <InviteModal
          groupId={group.id}
          groupName={group.name}
          onClose={() => setInviteOpen(false)}
        />
      )}
    </section>
  );
}
