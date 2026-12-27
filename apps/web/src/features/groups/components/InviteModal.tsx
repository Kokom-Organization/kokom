import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import type { Invite } from '../types.ts';
import { ErrorBanner } from './ErrorBanner.tsx';

export function InviteModal({
  groupId,
  groupName,
  onClose,
}: {
  groupId: string;
  groupName: string;
  onClose: () => void;
}) {
  const api = useGroupApi();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [expiresHours, setExpiresHours] = useState(48);
  const [maxUses, setMaxUses] = useState(5);
  const [createdInvite, setCreatedInvite] = useState<Invite | null>(null);
  const [copyError, setCopyError] = useState(false);
  const [copied, setCopied] = useState(false);

  const createMutation = useMutation({
    mutationFn: () =>
      api.createInvite(groupId, {
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        expiresAt: new Date(Date.now() + expiresHours * 3_600_000).toISOString(),
        maxUses,
      }),
    onSuccess: (invite) => {
      setCreatedInvite(invite);
      setEmail('');
      setPhone('');
      setCopied(false);
      void queryClient.invalidateQueries({ queryKey: ['group', groupId] });
    },
  });

  const existingInvites = api.listInvitesForGroup(groupId);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    createMutation.mutate();
  }

  function invitePath(token: string) {
    return `/invites/${token}`;
  }

  async function copyLink(token: string) {
    const fullUrl = `${window.location.origin}${invitePath(token)}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  }

  return (
    <div className="kg-modal-backdrop" role="dialog" aria-modal="true" aria-label="Invite members">
      <div className="kg-modal">
        <div className="kg-row-between">
          <h2>Invite to {groupName}</h2>
          <button type="button" className="kg-btn kg-btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <ErrorBanner error={createMutation.error} onDismiss={() => createMutation.reset()} />

        <p className="kg-muted">
          Create a link and share it with your friend. They can open it and join after signing in.
        </p>
        <form className="kg-form" onSubmit={handleSubmit}>
          <label className="kg-field">
            <span>Email (optional)</span>
            <input
              type="email"
              placeholder="friend@kokom.local"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="kg-field">
            <span>Phone (optional)</span>
            <input
              type="tel"
              placeholder="+91-9800000000"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />
          </label>
          <div className="kg-grid-2">
            <label className="kg-field">
              <span>Expires in (hours)</span>
              <input
                type="number"
                min={1}
                max={720}
                value={expiresHours}
                onChange={(event) => setExpiresHours(Number(event.target.value))}
                required
              />
            </label>
            <label className="kg-field">
              <span>Max uses</span>
              <input
                type="number"
                min={1}
                max={1000}
                value={maxUses}
                onChange={(event) => setMaxUses(Number(event.target.value))}
                required
              />
            </label>
          </div>
          <button
            type="submit"
            className="kg-btn kg-btn-primary"
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? 'Creating invite...' : 'Create invite link'}
          </button>
        </form>

        {createdInvite && (
          <div className="kg-alert kg-alert-success">
            <div>
              <strong>Your invite link is ready</strong>
              <label className="kg-field kg-mt-sm">
                <span>Invite link</span>
                <input
                  readOnly
                  value={`${window.location.origin}${invitePath(createdInvite.token)}`}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              {copyError && <p role="status">Select the link above and copy it manually.</p>}
              <div className="kg-row kg-mt-sm">
                <button
                  type="button"
                  className="kg-btn kg-btn-secondary"
                  onClick={() => void copyLink(createdInvite.token)}
                >
                  {copied ? 'Copied!' : 'Copy link'}
                </button>
                <Link className="kg-btn kg-btn-ghost" to={invitePath(createdInvite.token)}>
                  Open invite page
                </Link>
              </div>
            </div>
          </div>
        )}

        <div className="kg-mt">
          <h3>Links created in this session ({existingInvites.length})</h3>
          {existingInvites.length === 0 ? (
            <p className="kg-muted">No invites yet.</p>
          ) : (
            <ul className="kg-list">
              {existingInvites.map((invite) => {
                const expired = new Date(invite.expiresAt) <= new Date();
                const status = invite.revokedAt
                  ? 'Revoked'
                  : expired
                    ? 'Expired'
                    : invite.useCount >= invite.maxUses
                      ? 'Max used'
                      : 'Active';
                return (
                  <li key={invite.id} className="kg-list-item kg-row-between">
                    <div>
                      <code>{invite.token}</code>
                      <div className="kg-muted kg-small">
                        {invite.useCount}/{invite.maxUses} used
                        {invite.email ? ` • ${invite.email}` : ''}
                        {invite.phone ? ` • ${invite.phone}` : ''}
                      </div>
                    </div>
                    <div className="kg-row">
                      <span
                        className={`kg-badge ${status === 'Active' ? 'kg-badge-ok' : 'kg-badge-muted'}`}
                      >
                        {status}
                      </span>
                      <Link className="kg-link kg-small" to={invitePath(invite.token)}>
                        Preview
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
