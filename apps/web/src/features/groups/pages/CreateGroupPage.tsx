import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';

export function CreateGroupPage() {
  const api = useGroupApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const rules = api.getRules();

  const createMutation = useMutation({
    mutationFn: () => api.createGroup(name),
    onSuccess: (group) => {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      navigate(`/groups/${group.id}`);
    },
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    createMutation.mutate();
  }

  return (
    <section className="kg-page kg-narrow">
      <div className="kg-row-between">
        <h1>Create Group</h1>
        <Link to="/groups" className="kg-btn kg-btn-ghost">
          ← Back
        </Link>
      </div>

      <div className="kg-card">
        <ErrorBanner error={createMutation.error} onDismiss={() => createMutation.reset()} />

        <form className="kg-form" onSubmit={handleSubmit}>
          <label className="kg-field">
            <span>Group name</span>
            <input
              type="text"
              placeholder="e.g. College Friends, Flat 4B"
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          </label>
          <p className="kg-muted kg-small">
            You will become the group <strong>OWNER</strong> (member #1). Group size rules: min{' '}
            {rules['group.minSize']}, max {rules['group.maxSize']}.
          </p>
          <div className="kg-row">
            <button
              type="submit"
              className="kg-btn kg-btn-primary"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? 'Creating...' : 'Create Group'}
            </button>
            <Link to="/groups" className="kg-btn kg-btn-secondary">
              Cancel
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}
