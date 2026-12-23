import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';

export function GroupListPage() {
  const api = useGroupApi();
  const user = api.getCurrentUser();
  const [search, setSearch] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['groups', user.id],
    queryFn: () => api.listMyGroups(undefined, 50),
  });

  const groups = (data?.items ?? []).filter((group) =>
    group.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <section className="kg-page">
      <div className="kg-row-between">
        <div>
          <h1>My Groups</h1>
          <p className="kg-muted">
            Signed in as <strong>{user.name}</strong> ({user.role}) • Max group size rule:{' '}
            {api.getRules()['group.maxSize']}
          </p>
        </div>
        <div className="kg-row">
          <Link to="/invites/goa-join-2026" className="kg-btn kg-btn-secondary">
            Try Invite Link
          </Link>
          <Link to="/groups/new" className="kg-btn kg-btn-primary">
            + Create Group
          </Link>
        </div>
      </div>

      <ErrorBanner error={error} />

      <div className="kg-toolbar">
        <input
          type="search"
          placeholder="Search groups..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {isLoading ? (
        <p className="kg-muted">Loading groups...</p>
      ) : groups.length === 0 ? (
        <div className="kg-card kg-empty">
          <p>No groups found.</p>
          <Link to="/groups/new" className="kg-btn kg-btn-primary">
            Create your first group
          </Link>
        </div>
      ) : (
        <div className="kg-card-grid">
          {groups.map((group) => {
            const memberCount = api.getGroupMemberCount(group.id);
            const isOwner = group.ownerId === user.id;
            return (
              <article key={group.id} className="kg-card">
                <div className="kg-row-between">
                  <h2>
                    <Link to={`/groups/${group.id}`} className="kg-link">
                      {group.name}
                    </Link>
                  </h2>
                  {group.disbandedAt ? (
                    <span className="kg-badge kg-badge-danger">Disbanded</span>
                  ) : isOwner ? (
                    <span className="kg-badge kg-badge-ok">Owner</span>
                  ) : (
                    <span className="kg-badge kg-badge-muted">Member</span>
                  )}
                </div>
                <p className="kg-muted kg-small">
                  {memberCount} member{memberCount === 1 ? '' : 's'} • Owner:{' '}
                  {api.getUserName(group.ownerId)}
                </p>
                <div className="kg-row kg-mt-sm">
                  <Link to={`/groups/${group.id}`} className="kg-btn kg-btn-secondary">
                    Dashboard
                  </Link>
                  <Link to={`/groups/${group.id}/members`} className="kg-btn kg-btn-ghost">
                    Members
                  </Link>
                  <Link to={`/groups/${group.id}/photos`} className="kg-btn kg-btn-ghost">
                    Photos
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
