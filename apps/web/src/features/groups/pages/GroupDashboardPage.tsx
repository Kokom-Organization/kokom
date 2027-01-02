import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PicturePicker } from '../../../ui/PicturePicker.tsx';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';
import { ConfirmAction } from '../components/ConfirmAction.tsx';

export function GroupDashboardPage() {
  const { id = '' } = useParams();
  const api = useGroupApi();
  const user = api.getCurrentUser();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const group = useQuery({
    queryKey: ['group', id, user.id],
    queryFn: () => api.getGroup(id),
    enabled: Boolean(id),
  });
  const rename = useMutation({
    mutationFn: () => api.renameGroup(id, name.trim()),
    onSuccess: () => {
      setName('');
      setNotice('Group name updated.');
      void client.invalidateQueries({ queryKey: ['group', id] });
      void client.invalidateQueries({ queryKey: ['groups'] });
    },
  });
  const picture = useMutation({
    mutationFn: (avatarUrl: string | null) => api.updateGroupProfile(id, avatarUrl),
    onSuccess: (updated) => {
      client.setQueryData(['group', id, user.id], updated);
      setNotice('Group picture updated.');
      void client.invalidateQueries({ queryKey: ['groups'] });
      void client.invalidateQueries({ queryKey: ['group', id] });
    },
  });
  const leave = useMutation({
    mutationFn: () => api.leaveGroup(id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['groups'] });
      navigate('/groups');
    },
    onError: () => setConfirmLeave(false),
  });
  const data = group.data;
  if (!data) return <ErrorBanner error={group.error} />;
  const owner = data.ownerId === user.id;
  function submit(event: FormEvent) {
    event.preventDefault();
    rename.mutate();
  }
  return (
    <section className="kg-page group-settings">
      <h2>Group settings</h2>
      <p className="kg-muted">The details that make this space yours.</p>
      <ErrorBanner error={picture.error ?? rename.error ?? leave.error} />
      {notice && (
        <p className="kg-alert kg-alert-success" role="status">
          {notice}
        </p>
      )}
      <dl className="group-settings-facts">
        <div>
          <dt>Group owner</dt>
          <dd>{api.getUserName(data.ownerId)}</dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{new Date(data.createdAt).toLocaleDateString(undefined, { dateStyle: 'long' })}</dd>
        </div>
      </dl>
      {owner && !data.disbandedAt && (
        <PicturePicker
          value={data.avatarUrl}
          name={data.name}
          label="Group profile picture"
          disabled={picture.isPending}
          onChange={(value) => picture.mutate(value)}
        />
      )}
      {owner && !data.disbandedAt && (
        <form className="group-settings-form" onSubmit={submit} aria-label="Rename group">
          <label className="kg-field">
            <span>Group name</span>
            <input
              type="text"
              maxLength={120}
              placeholder={data.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>
          <button
            type="submit"
            className="kg-btn kg-btn-primary"
            disabled={rename.isPending || !name.trim() || name.trim() === data.name}
          >
            {rename.isPending ? 'Saving...' : 'Save name'}
          </button>
        </form>
      )}
      {!owner && (
        <p className="kg-muted">The group owner can change the name and manage members.</p>
      )}
      <div className="group-settings-leave">
        <h3>Leave this group</h3>
        <p className="kg-muted">
          {owner
            ? 'Make another member the owner before leaving.'
            : 'You will need a new invite if you want to come back.'}
        </p>
        {owner ? (
          <Link to={`/groups/${id}/members`} className="kg-btn kg-btn-secondary">
            Manage members
          </Link>
        ) : (
          <button
            type="button"
            className="kg-btn kg-btn-danger"
            disabled={leave.isPending || Boolean(data.disbandedAt)}
            onClick={() => setConfirmLeave(true)}
          >
            Leave group
          </button>
        )}
      </div>
      {confirmLeave && (
        <ConfirmAction
          title="Leave this group?"
          label="Leave group"
          pending={leave.isPending}
          onClose={() => setConfirmLeave(false)}
          onConfirm={() => leave.mutate()}
        >
          You will lose access to the group chat and need a new invite to join again.
        </ConfirmAction>
      )}
    </section>
  );
}
