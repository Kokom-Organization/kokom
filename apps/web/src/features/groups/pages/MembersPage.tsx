import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { InviteModal } from '../components/InviteModal.tsx';

export function MembersPage() {
  const { id = '' } = useParams();
  const api = useGroupApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = api.getCurrentUser();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const groupQuery = useQuery({
    queryKey: ['group', id, user.id],
    queryFn: () => api.getGroup(id),
    enabled: Boolean(id),
  });

  const membersQuery = useQuery({
    queryKey: ['members', id, user.id],
    queryFn: () => api.listMembers(id, undefined, 50),
    enabled: Boolean(id),
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => api.removeMember(id, userId),
    onSuccess: (_res, userId) => {
      setNotice(`Removed ${api.getUserName(userId)}.`);
      void queryClient.invalidateQueries({ queryKey: ['members', id] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const transferMutation = useMutation({
    mutationFn: (newOwnerId: string) => api.transferOwnership(id, newOwnerId),
    onSuccess: (_res, newOwnerId) => {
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
  const members = membersQuery.data?.items ?? [];
  const isOwner = group?.ownerId === user.id;

  return (
    <section className="kg-page">
      <div className="kg-row-between">
        <div>
          <Link to={`/groups/${id}`} className="kg-link kg-small">
            ← Back to Dashboard
          </Link>
          <h1>Members — {group?.name ?? '...'}</h1>
          <p className="kg-muted">
            {members.length} / {api.getRules()['group.maxSize']} members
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
            onClick={() => leaveMutation.mutate()}
          >
            Leave Group
          </button>
        </div>
      </div>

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

      <div className="kg-card">
        <ul className="kg-list">
          {members.map((member) => {
            const isSelf = member.userId === user.id;
            return (
              <li key={member.id} className="kg-list-item kg-row-between">
                <div>
                  <strong>
                    {api.getUserName(member.userId)} {isSelf ? '(You)' : ''}
                  </strong>
                  <div className="kg-muted kg-small">
                    Joined {new Date(member.joinedAt).toLocaleDateString()}
                  </div>
                </div>
                <div className="kg-row">
                  <span
                    className={`kg-badge ${member.role === 'OWNER' ? 'kg-badge-ok' : 'kg-badge-muted'}`}
                  >
                    {member.role}
                  </span>
                  {isOwner && !isSelf && !group?.disbandedAt && (
                    <>
                      <button
                        type="button"
                        className="kg-btn kg-btn-secondary"
                        disabled={transferMutation.isPending}
                        onClick={() => transferMutation.mutate(member.userId)}
                      >
                        Make Owner
                      </button>
                      <button
                        type="button"
                        className="kg-btn kg-btn-danger"
                        disabled={removeMutation.isPending}
                        onClick={() => removeMutation.mutate(member.userId)}
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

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
