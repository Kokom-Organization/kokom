import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';

export function AcceptInvitePage() {
  const { token = '' } = useParams();
  const api = useGroupApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = api.getCurrentUser();
  const [manualToken, setManualToken] = useState(token);
  const [declined, setDeclined] = useState(false);

  const previewQuery = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api.previewInvite(token),
    enabled: Boolean(token),
    retry: false,
  });

  const acceptMutation = useMutation({
    mutationFn: () => api.acceptInvite(token),
    onSuccess: (membership) => {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      void queryClient.invalidateQueries({ queryKey: ['members', membership.groupId] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      navigate(`/groups/${membership.groupId}`);
    },
  });

  const declineMutation = useMutation({
    mutationFn: () => api.declineInvite(token),
    onSuccess: () => setDeclined(true),
  });

  function handleLookup(event: FormEvent) {
    event.preventDefault();
    const cleaned = manualToken.trim();
    if (cleaned) {
      setDeclined(false);
      acceptMutation.reset();
      declineMutation.reset();
      navigate(`/invites/${encodeURIComponent(cleaned)}`);
    }
  }

  const invite = previewQuery.data;
  const rules = api.getRules();

  return (
    <section className="kg-page kg-narrow">
      <div className="kg-row-between">
        <h1>Group Invite</h1>
        <Link to="/groups" className="kg-btn kg-btn-ghost">
          ← My Groups
        </Link>
      </div>

      <form className="kg-card kg-row" onSubmit={handleLookup}>
        <input
          type="text"
          placeholder="Enter invite token..."
          value={manualToken}
          onChange={(event) => setManualToken(event.target.value)}
        />
        <button type="submit" className="kg-btn kg-btn-secondary">
          Load
        </button>
      </form>

      <div className="kg-row kg-small kg-muted kg-mt-sm">
        <span>Demo tokens:</span>
        <Link className="kg-link" to="/invites/goa-join-2026">
          goa-join-2026 (valid)
        </Link>
        <Link className="kg-link" to="/invites/expired-room-link">
          expired-room-link
        </Link>
        <Link className="kg-link" to="/invites/revoked-demo-link">
          revoked-demo-link
        </Link>
      </div>

      <div className="kg-card kg-mt">
        <ErrorBanner error={previewQuery.error ?? acceptMutation.error ?? declineMutation.error} />

        {declined ? (
          <div>
            <h2>Invite declined</h2>
            <p className="kg-muted">You chose not to join this group.</p>
            <Link to="/groups" className="kg-btn kg-btn-primary">
              Go to My Groups
            </Link>
          </div>
        ) : previewQuery.isLoading ? (
          <p className="kg-muted">Loading invite details...</p>
        ) : invite ? (
          <>
            <h2>You are invited to {invite.groupName}</h2>
            <p className="kg-muted">
              Invited by <strong>{api.getUserName(invite.createdBy)}</strong> • Currently{' '}
              {invite.memberCount} / {rules['group.maxSize']} members
            </p>
            <p className="kg-muted kg-small">
              Uses: {invite.useCount} / {invite.maxUses} • Expires{' '}
              {new Date(invite.expiresAt).toLocaleString()}
            </p>
            <p className="kg-muted kg-small">
              Join checks for <strong>{user.name}</strong>: age {rules['group.join.minAge']}–
              {rules['group.join.maxAge']}, group max size {rules['group.maxSize']}.
            </p>
            <div className="kg-row kg-mt">
              <button
                type="button"
                className="kg-btn kg-btn-primary"
                disabled={acceptMutation.isPending}
                onClick={() => acceptMutation.mutate()}
              >
                {acceptMutation.isPending ? 'Joining...' : 'Accept & Join'}
              </button>
              <button
                type="button"
                className="kg-btn kg-btn-secondary"
                disabled={declineMutation.isPending}
                onClick={() => declineMutation.mutate()}
              >
                Decline
              </button>
            </div>
          </>
        ) : !token ? (
          <p className="kg-muted">Enter an invite token above to preview and accept it.</p>
        ) : null}
      </div>
    </section>
  );
}
