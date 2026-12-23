import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useGroupApi } from '../context.tsx';
import { ErrorBanner } from '../components/ErrorBanner.tsx';

export function AdminGroupsPage() {
  const api = useGroupApi();
  const queryClient = useQueryClient();
  const user = api.getCurrentUser();
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'DISBANDED'>('ALL');
  const [notice, setNotice] = useState<string | null>(null);

  const adminQuery = useQuery({
    queryKey: ['admin-groups', user.id],
    queryFn: () => api.listAdminGroups(undefined, 50),
    retry: false,
  });

  const disbandMutation = useMutation({
    mutationFn: (groupId: string) => api.disbandGroup(groupId),
    onSuccess: (updated) => {
      setNotice(`Disbanded "${updated.name}".`);
      void queryClient.invalidateQueries({ queryKey: ['admin-groups'] });
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
    },
  });

  const allGroups = adminQuery.data?.items ?? [];
  const filtered = allGroups.filter((group) => {
    if (filter === 'ACTIVE') return !group.disbandedAt;
    if (filter === 'DISBANDED') return Boolean(group.disbandedAt);
    return true;
  });

  return (
    <section className="kg-page">
      <div className="kg-row-between">
        <div>
          <h1>Admin — Group Management</h1>
          <p className="kg-muted">
            Requires <strong>ADMIN</strong> role (switch user in header to test).
          </p>
        </div>
        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value as 'ALL' | 'ACTIVE' | 'DISBANDED')}
        >
          <option value="ALL">All groups</option>
          <option value="ACTIVE">Active only</option>
          <option value="DISBANDED">Disbanded only</option>
        </select>
      </div>

      <ErrorBanner error={adminQuery.error ?? disbandMutation.error} />
      {notice && <div className="kg-alert kg-alert-success">{notice}</div>}

      {adminQuery.data && (
        <div className="kg-card kg-table-wrap">
          <table className="kg-table">
            <thead>
              <tr>
                <th>Group</th>
                <th>Owner</th>
                <th>Members</th>
                <th>Storage</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((group) => (
                <tr key={group.id}>
                  <td>
                    <strong>{group.name}</strong>
                    <div className="kg-muted kg-small">{group.id}</div>
                  </td>
                  <td>{api.getUserName(group.ownerId)}</td>
                  <td>{api.getGroupMemberCount(group.id)}</td>
                  <td>{(api.getGroupStorageBytes(group.id) / 1024 / 1024).toFixed(2)} MB</td>
                  <td>
                    {group.disbandedAt ? (
                      <span className="kg-badge kg-badge-danger">Disbanded</span>
                    ) : (
                      <span className="kg-badge kg-badge-ok">Active</span>
                    )}
                  </td>
                  <td>
                    {group.disbandedAt ? (
                      <span className="kg-muted kg-small">—</span>
                    ) : (
                      <button
                        type="button"
                        className="kg-btn kg-btn-danger"
                        disabled={disbandMutation.isPending}
                        onClick={() => disbandMutation.mutate(group.id)}
                      >
                        Disband
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
